import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb } from "./harness";
import { runScoringJob, torontoParts, type DuePrediction, type PriceSource, type ScoringStore } from "../../src/lib/scoring-job";
import type { DailyBar } from "../../src/lib/scoring";
import { TwelveDataError } from "../../src/lib/twelvedata";

/** The real job, against real Postgres + the real triggers, acting as the service role. */
function pgStore(db: PGlite): ScoringStore {
  return {
    async listDue(today) {
      const r = await as<DuePrediction>(
        db,
        "service_role",
        `select id, ticker, exchange, benchmark, prediction_type, direction, price_at_call, benchmark_price_at_call,
                target_price, to_char(deadline,'YYYY-MM-DD') as deadline, created_at::text as created_at,
                to_char(claimed_call_date,'YYYY-MM-DD') as claimed_call_date
           from public.predictions where status = 'open' and deadline <= $1::date order by deadline, created_at`,
        [today],
      );
      return r.rows;
    },
    async insertOutcome(id, o) {
      await as(
        db,
        "service_role",
        `insert into public.outcomes (prediction_id, close_on_deadline, close_date, stock_return_pct, benchmark_return_pct, excess_return_pct, correct)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, o.close_on_deadline, o.close_date, o.stock_return_pct, o.benchmark_return_pct, o.excess_return_pct, o.correct],
      );
    },
    async logRun(run) {
      await as(
        db,
        "service_role",
        `insert into public.scoring_runs (started_at, trigger, status, due_count, resolved, failed, errors, resolved_ids, note)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [run.started_at, run.trigger, run.status, run.due_count, run.resolved, run.failed, JSON.stringify(run.errors), run.resolved_ids, run.note],
      );
    },
  };
}

const bar = (date: string, close: number, high = close, low = close): DailyBar => ({ date, close, high, low });

/** Fake Twelve Data: series keyed by "SYMBOL|adjust"; "raw" falls back to adjusted (no split). */
function fakePrices(series: Record<string, DailyBar[]>, fail?: (symbol: string) => Error | null): PriceSource {
  return {
    async dailyBars(i, start, end, adjust) {
      const err = fail?.(i.symbol);
      if (err) throw err;
      const s = series[`${i.symbol}|${adjust}`] ?? series[`${i.symbol}|splits`];
      if (!s) throw new TwelveDataError(`no data for ${i.symbol}`, 404);
      return s.filter((b) => b.date >= start && b.date <= end);
    },
  };
}

async function addUnverified(db: PGlite, o: { ticker: string; exchange: string; bench: string; price: number; benchPrice: number; type?: string; dir?: string; target?: number | null; call: string; deadline: string }) {
  const r = await as<{ id: string }>(
    db,
    "service_role",
    `insert into public.predictions (ticker, exchange, price_at_call, benchmark, benchmark_price_at_call, prediction_type,
       direction, target_price, deadline, confidence_pct, thesis, kill_criteria, is_unverified, claimed_call_date)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,70,'t','k',true,$10) returning id`,
    [o.ticker, o.exchange, o.price, o.bench, o.benchPrice, o.type ?? "direction", o.dir ?? "up", o.target ?? null, o.deadline, o.call],
  );
  return r.rows[0].id;
}

const NOW = new Date("2026-12-21T22:35:00Z"); // 5:35 pm Toronto, Mon 21 Dec 2026

let db: PGlite;
beforeEach(async () => {
  db = await freshDb();
});

const runs = async () =>
  (await as<{ status: string; resolved: number; failed: number; errors: { error: string }[]; note: string | null }>(db, "anon", `select * from public.scoring_runs order by id`)).rows;
const outcome = async (id: string) =>
  (await as<Record<string, unknown>>(db, "anon", `select * from public.outcomes where prediction_id = $1`, [id])).rows[0];
const status = async (id: string) =>
  (await as<{ status: string }>(db, "anon", `select status from public.predictions where id = $1`, [id])).rows[0].status;

describe("torontoParts", () => {
  it("converts UTC to Toronto date and hour, across DST", () => {
    expect(torontoParts(new Date("2026-12-21T22:35:00Z"))).toEqual({ date: "2026-12-21", hour: 17 });
    expect(torontoParts(new Date("2026-07-01T03:30:00Z"))).toEqual({ date: "2026-06-30", hour: 23 });
  });
});

describe("runScoringJob", () => {
  it("resolves a due call, writes the outcome, logs the run publicly", async () => {
    const id = await addUnverified(db, { ticker: "SHOP", exchange: "TSX", bench: "XIC.TO", price: 100, benchPrice: 40, call: "2026-11-02", deadline: "2026-12-19" });
    const prices = fakePrices({
      "SHOP|splits": [bar("2026-11-02", 99), bar("2026-12-18", 107)], // deadline is Sat 12-19 -> uses Fri 12-18
      "XIC|splits": [bar("2026-11-02", 40), bar("2026-12-18", 41)],
    });
    const run = await runScoringJob({ store: pgStore(db), prices, now: NOW, trigger: "manual" });
    expect(run).toMatchObject({ status: "ok", due_count: 1, resolved: 1, failed: 0 });

    const o = await outcome(id);
    expect(Number(o.close_on_deadline)).toBe(107);
    expect(o.close_date).toBeTruthy();
    expect(Number(o.stock_return_pct)).toBe(7);
    expect(Number(o.benchmark_return_pct)).toBe(2.5);
    expect(o.correct).toBe(true);
    expect(await status(id)).toBe("resolved");
    expect((await runs())[0]).toMatchObject({ status: "ok", resolved: 1 });
  });

  it("on API failure: logs the error, leaves the call open, and the next run retries", async () => {
    const id = await addUnverified(db, { ticker: "AAPL", exchange: "NASDAQ", bench: "SPY", price: 200, benchPrice: 600, dir: "down", call: "2026-11-02", deadline: "2026-12-18" });
    const down = fakePrices({}, () => new TwelveDataError("/time_series: Internal error", 500));
    const r1 = await runScoringJob({ store: pgStore(db), prices: down, now: NOW });
    expect(r1).toMatchObject({ status: "failed", resolved: 0, failed: 1 });
    expect(r1.errors[0].error).toMatch(/Internal error/);
    expect(await status(id)).toBe("open");
    expect(await outcome(id)).toBeUndefined();

    const up = fakePrices({
      "AAPL|splits": [bar("2026-11-02", 200), bar("2026-12-18", 190)],
      "SPY|splits": [bar("2026-11-02", 600), bar("2026-12-18", 606)],
    });
    const r2 = await runScoringJob({ store: pgStore(db), prices: up, now: new Date("2026-12-22T22:35:00Z") });
    expect(r2).toMatchObject({ status: "ok", resolved: 1 });
    expect((await outcome(id)).correct).toBe(true);
    expect((await runs()).map((r) => r.status)).toEqual(["failed", "ok"]);
  });

  it("never guesses: a missing close stays open with an error", async () => {
    const id = await addUnverified(db, { ticker: "RY", exchange: "TSX", bench: "XIC.TO", price: 150, benchPrice: 40, call: "2026-11-02", deadline: "2026-12-18" });
    const prices = fakePrices({
      "RY|splits": [bar("2026-11-02", 150), bar("2026-11-30", 160)], // nothing near the deadline
      "XIC|splits": [bar("2026-11-02", 40), bar("2026-12-18", 41)],
    });
    const r = await runScoringJob({ store: pgStore(db), prices, now: NOW });
    expect(r.status).toBe("failed");
    expect(r.errors[0].error).toMatch(/No stock close/);
    expect(await status(id)).toBe("open");
  });

  it("handles a 2-for-1 split between call and deadline", async () => {
    // Called at $200 before the split; after the split the stock trades ~$104 (= $208 pre-split). Up call is right.
    const id = await addUnverified(db, { ticker: "NVDA", exchange: "NASDAQ", bench: "SPY", price: 200, benchPrice: 600, call: "2026-11-02", deadline: "2026-12-18" });
    const prices = fakePrices({
      "NVDA|splits": [bar("2026-11-02", 100), bar("2026-12-18", 104)],
      "NVDA|none": [bar("2026-11-02", 200), bar("2026-12-18", 104)],
      "SPY|splits": [bar("2026-11-02", 600), bar("2026-12-18", 612)],
    });
    const r = await runScoringJob({ store: pgStore(db), prices, now: NOW });
    expect(r.status).toBe("ok");
    const o = await outcome(id);
    expect(o.correct).toBe(true);
    expect(Number(o.stock_return_pct)).toBe(4);
    expect(Number(o.close_on_deadline)).toBe(104); // as printed that day
  });

  it("target call uses daily highs after the call day", async () => {
    const id = await addUnverified(db, { ticker: "TD", exchange: "TSX", bench: "XIC.TO", price: 80, benchPrice: 40, type: "target_price", target: 90, call: "2026-11-02", deadline: "2026-12-18" });
    const prices = fakePrices({
      "TD|splits": [bar("2026-11-02", 80, 95, 79), bar("2026-11-20", 88, 90.5, 86), bar("2026-12-18", 85)],
      "XIC|splits": [bar("2026-11-02", 40), bar("2026-12-18", 41)],
    });
    await runScoringJob({ store: pgStore(db), prices, now: NOW });
    expect((await outcome(id)).correct).toBe(true);
  });

  it("waits until after 5 pm Toronto to score calls due today; stops on rate limit", async () => {
    const today = await addUnverified(db, { ticker: "SHOP", exchange: "TSX", bench: "XIC.TO", price: 100, benchPrice: 40, call: "2026-11-02", deadline: "2026-12-21" });
    const prices = fakePrices({}, () => new TwelveDataError("rate limited", 429));
    const noon = new Date("2026-12-21T17:00:00Z"); // noon Toronto
    const r = await runScoringJob({ store: pgStore(db), prices, now: noon });
    expect(r).toMatchObject({ status: "ok", due_count: 0 });
    expect(r.note).toMatch(/wait until after 17:00/);

    await addUnverified(db, { ticker: "RY", exchange: "TSX", bench: "XIC.TO", price: 150, benchPrice: 40, call: "2026-11-02", deadline: "2026-12-18" });
    const r2 = await runScoringJob({ store: pgStore(db), prices, now: NOW });
    expect(r2.failed).toBe(1); // stopped after the first 429
    expect(r2.note).toMatch(/Rate-limited.*1 call/);
    expect(await status(today)).toBe("open");
  });

  it("scoring_runs is append-only and only the server can write it", async () => {
    await runScoringJob({ store: pgStore(db), prices: fakePrices({}), now: NOW });
    await expect(db.query(`update public.scoring_runs set status = 'ok'`)).rejects.toThrow(/not allowed/);
    await expect(db.query(`delete from public.scoring_runs`)).rejects.toThrow(/not allowed/);
    await expect(
      as(db, "anon", `insert into public.scoring_runs (started_at, trigger, status) values (now(), 'manual', 'ok')`),
    ).rejects.toThrow(/permission denied/);
  });
});
