import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, OWNER } from "./harness";
import { createPrediction, reviewPrediction, type CreateDeps } from "../../src/lib/create-prediction";
import type { PredictionFields } from "../../src/lib/prediction-input";
import type { Viewer } from "../../src/lib/supabase/server";
import { torontoParts } from "../../src/lib/scoring-job";

const TODAY = torontoParts(new Date()).date;
const plus = (d: number) => {
  const x = new Date(`${TODAY}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
};

const fields: PredictionFields = {
  ticker: "shop",
  exchange: "TSX",
  prediction_type: "direction",
  direction: "up",
  target_price: "",
  deadline: plus(40),
  confidence_pct: "70",
  thesis: "Holiday GMV beat.",
  kill_criteria: "Closes below C$190.",
  is_unverified: false,
  claimed_call_date: "",
};

let db: PGlite;
beforeEach(async () => {
  db = await freshDb();
});

const owner: Viewer = { kind: "owner", userId: OWNER, email: "dev@example.com" };

function deps(viewer: Viewer, latest = 212.4): CreateDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    viewer,
    today: TODAY,
    prices: {
      latest: async (i) => {
        calls.push(`latest:${i.symbol}:${i.mic}`);
        return i.symbol === "XIC" ? 38.2 : latest;
      },
      dailyBars: async (i, _s, end, adjust) => {
        calls.push(`bars:${i.symbol}:${adjust}`);
        return [{ date: end, close: i.symbol === "XIC" ? 35 : 150, high: 0, low: 0 }];
      },
    },
    store: {
      async recentDuplicate(v) {
        const r = await as<{ id: string }>(
          db,
          "service_role",
          `select id from public.predictions where ticker=$1 and prediction_type=$2 and direction=$3 and deadline=$4 and thesis=$5
             and target_price is not distinct from $6 and created_at > now() - interval '10 minutes' limit 1`,
          [v.ticker, v.prediction_type, v.direction, v.deadline, v.thesis, v.target_price],
        );
        return r.rows[0]?.id ?? null;
      },
      async insert(row) {
        const r = await as<{ id: string }>(
          db,
          "service_role",
          `insert into public.predictions (ticker, exchange, price_at_call, benchmark, benchmark_price_at_call, prediction_type,
             direction, target_price, deadline, confidence_pct, thesis, kill_criteria, is_unverified, claimed_call_date)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
          [row.ticker, row.exchange, row.price_at_call, row.benchmark, row.benchmark_price_at_call, row.prediction_type, row.direction,
           row.target_price, row.deadline, row.confidence_pct, row.thesis, row.kill_criteria, row.is_unverified, row.claimed_call_date],
        );
        return r.rows[0].id;
      },
    },
  };
}

const count = async () => (await db.query<{ n: number }>(`select count(*)::int n from public.predictions`)).rows[0].n;

describe("createPrediction (admin save path)", () => {
  it("anonymous visitors and non-owner accounts cannot save, and nothing is written", async () => {
    for (const v of [
      { kind: "anonymous" } as Viewer,
      { kind: "not-owner", userId: "x", email: "x@example.com", ownerConfigured: true } as Viewer,
    ]) {
      const d = deps(v);
      const r = await createPrediction(fields, d);
      expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Only the site owner/) });
      expect(d.calls).toEqual([]); // didn't even spend an API call
    }
    expect(await count()).toBe(0);
  });

  it("owner saves; price and benchmark price come from the server's data source, not the form", async () => {
    const d = deps(owner, 212.4);
    const r = await createPrediction({ ...fields, ...({ price_at_call: "1.00" } as object) } as PredictionFields, d);
    expect(r.ok).toBe(true);
    const row = (await db.query<{ ticker: string; price_at_call: string; benchmark: string; benchmark_price_at_call: string; status: string }>(
      `select * from public.predictions`,
    )).rows[0];
    expect(row).toMatchObject({ ticker: "SHOP", benchmark: "XIC.TO", status: "open" });
    expect(Number(row.price_at_call)).toBe(212.4);
    expect(Number(row.benchmark_price_at_call)).toBe(38.2);
    expect(d.calls).toEqual(expect.arrayContaining(["latest:SHOP:XTSE", "latest:XIC:XTSE"]));
  });

  it("refuses to save the same call twice in a row (double-click guard)", async () => {
    expect((await createPrediction(fields, deps(owner))).ok).toBe(true);
    const again = await createPrediction(fields, deps(owner));
    expect(again).toMatchObject({ ok: false, error: expect.stringMatching(/already saved/) });
    expect(await count()).toBe(1);
  });

  it("checks a target against the server price", async () => {
    const r = await reviewPrediction({ ...fields, prediction_type: "target_price", target_price: "200" }, deps(owner, 212.4));
    expect(r).toMatchObject({ ok: false, fieldErrors: { target_price: expect.stringMatching(/above/) } });
  });

  it("a data-source failure saves nothing", async () => {
    const d = deps(owner);
    d.prices.latest = async () => {
      throw new Error("/price: symbol not found");
    };
    const r = await createPrediction(fields, d);
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/symbol not found/) });
    expect(await count()).toBe(0);
  });

  it("pre-launch calls use the official raw close on the claimed date and are marked unverified", async () => {
    const d = deps(owner);
    const r = await createPrediction(
      { ...fields, is_unverified: true, claimed_call_date: "2026-03-02", deadline: "2026-06-30" },
      d,
    );
    expect(r.ok).toBe(true);
    const row = (await db.query<{ is_unverified: boolean; price_at_call: string; claimed_call_date: string }>(
      `select is_unverified, price_at_call, claimed_call_date::text from public.predictions`,
    )).rows[0];
    expect(row.is_unverified).toBe(true);
    expect(Number(row.price_at_call)).toBe(150);
    expect(d.calls).toContain("bars:SHOP:none");
  });
});
