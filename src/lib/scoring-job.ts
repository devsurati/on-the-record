/**
 * The daily scoring job. Storage and prices are injected, so the same code runs in the Vercel cron,
 * in tests against real Postgres, and in the sample-ticker script.
 *
 * Never guesses: any missing or bad data -> that prediction stays open, the error is logged,
 * and the next run tries again.
 */
import { scorePrediction, type DailyBar, type Outcome, type ScorablePrediction } from "./scoring";
import { addDays, BENCHMARK_INSTRUMENT, instrumentFor, TwelveDataError, type Instrument } from "./twelvedata";

export const TZ = "America/Toronto";
/** Don't score a call whose deadline is today until this Toronto hour (markets close at 16:00). */
export const SAME_DAY_EARLIEST_HOUR = 17;
/** Keep each run inside a serverless time budget and the data plan's per-minute credits. Rest go next run. */
export const MAX_PER_RUN = 25;

export interface DuePrediction {
  id: string;
  ticker: string;
  exchange: string;
  benchmark: string;
  prediction_type: ScorablePrediction["prediction_type"];
  direction: ScorablePrediction["direction"];
  price_at_call: number | string;
  benchmark_price_at_call: number | string;
  target_price: number | string | null;
  deadline: string;
  created_at: string;
  claimed_call_date: string | null;
}

export interface ScoringStore {
  /** Open predictions with deadline <= today (Toronto), oldest deadline first. */
  listDue(todayToronto: string): Promise<DuePrediction[]>;
  insertOutcome(predictionId: string, o: Outcome): Promise<void>;
  logRun(run: RunLog): Promise<void>;
}

export interface PriceSource {
  dailyBars(i: Instrument, start: string, end: string, adjust: "splits" | "none"): Promise<DailyBar[]>;
}

export interface RunError {
  prediction_id: string;
  ticker: string;
  error: string;
}

export interface RunLog {
  started_at: string;
  trigger: "cron" | "manual";
  status: "ok" | "partial" | "failed" | "skipped";
  due_count: number;
  resolved: number;
  failed: number;
  errors: RunError[];
  resolved_ids: string[];
  note: string | null;
}

export function torontoParts(d: Date): { date: string; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const n = (v: number | string) => Number(v);

/** The last bar on or before `date`. */
const barOnOrBefore = (bars: DailyBar[], date: string) => [...bars].reverse().find((b) => b.date <= date) ?? null;

/**
 * Twelve Data's daily bars are split-adjusted to today. price_at_call was a raw live price.
 * To compare like with like, scale the call-time price by (adjusted / raw) on the call day.
 * Without a split the factor is 1.
 */
async function splitCheck(
  prices: PriceSource,
  i: Instrument,
  callDate: string,
  end: string,
  adjusted: DailyBar[],
): Promise<{ factor: number; raw: DailyBar[] }> {
  const raw = await prices.dailyBars(i, addDays(callDate, -7), end, "none");
  const a = barOnOrBefore(adjusted, callDate);
  const r = barOnOrBefore(raw, callDate);
  if (!a || !r || a.date !== r.date) throw new Error(`No ${i.symbol} bar around the call date ${callDate} to check for splits`);
  const f = a.close / r.close;
  return { factor: Math.abs(f - 1) < 0.001 ? 1 : f, raw };
}

export async function scoreOne(
  p: DuePrediction,
  prices: PriceSource,
  benchCache: Map<string, Promise<DailyBar[]>>,
): Promise<Outcome> {
  const callDate = p.claimed_call_date ?? torontoParts(new Date(p.created_at)).date;
  const start = addDays(callDate, -7); // reaches back to a trading day for split checks
  const stockI = instrumentFor(p.ticker, p.exchange);
  const benchI = BENCHMARK_INSTRUMENT[p.benchmark];
  if (!benchI) throw new Error(`Unknown benchmark ${p.benchmark}`);

  const stockBars = await prices.dailyBars(stockI, start, p.deadline, "splits");
  const key = `${p.benchmark}|${start}|${p.deadline}`;
  if (!benchCache.has(key)) benchCache.set(key, prices.dailyBars(benchI, start, p.deadline, "splits"));
  const benchBars = await benchCache.get(key)!;

  const stockSplit = await splitCheck(prices, stockI, callDate, p.deadline, stockBars);
  const sf = stockSplit.factor;
  const bf = (await splitCheck(prices, benchI, callDate, callDate, benchBars)).factor;

  const res = scorePrediction(
    {
      prediction_type: p.prediction_type,
      direction: p.direction,
      price_at_call: n(p.price_at_call) * sf,
      benchmark_price_at_call: n(p.benchmark_price_at_call) * bf,
      target_price: p.target_price == null ? null : n(p.target_price) * sf,
      call_date: callDate,
      deadline: p.deadline,
    },
    stockBars,
    benchBars,
  );
  if (!res.ok) throw new Error(res.error);
  // Store the close as printed that day (un-adjusted), so it matches what anyone can look up.
  const rawClose = stockSplit.raw.find((b) => b.date === res.outcome.close_date);
  if (!rawClose) throw new Error(`No unadjusted ${p.ticker} close for ${res.outcome.close_date}`);
  return { ...res.outcome, close_on_deadline: rawClose.close };
}

export async function runScoringJob(opts: {
  store: ScoringStore;
  prices: PriceSource;
  now?: Date;
  trigger?: "cron" | "manual";
}): Promise<RunLog> {
  const now = opts.now ?? new Date();
  const { date: today, hour } = torontoParts(now);
  const log: RunLog = {
    started_at: now.toISOString(),
    trigger: opts.trigger ?? "cron",
    status: "ok",
    due_count: 0,
    resolved: 0,
    failed: 0,
    errors: [],
    resolved_ids: [],
    note: null,
  };
  const notes: string[] = [];

  try {
    let due = await opts.store.listDue(today);
    if (hour < SAME_DAY_EARLIEST_HOUR) {
      const sameDay = due.filter((p) => p.deadline === today).length;
      if (sameDay) notes.push(`${sameDay} call(s) due today wait until after ${SAME_DAY_EARLIEST_HOUR}:00 Toronto`);
      due = due.filter((p) => p.deadline < today);
    }
    if (due.length > MAX_PER_RUN) {
      notes.push(`${due.length - MAX_PER_RUN} call(s) deferred to the next run (limit ${MAX_PER_RUN} per run)`);
      due = due.slice(0, MAX_PER_RUN);
    }
    log.due_count = due.length;

    const benchCache = new Map<string, Promise<DailyBar[]>>();
    for (let i = 0; i < due.length; i++) {
      const p = due[i];
      try {
        const outcome = await scoreOne(p, opts.prices, benchCache);
        await opts.store.insertOutcome(p.id, outcome);
        log.resolved++;
        log.resolved_ids.push(p.id);
      } catch (e) {
        log.failed++;
        log.errors.push({ prediction_id: p.id, ticker: p.ticker, error: (e as Error).message });
        if (e instanceof TwelveDataError && e.code === 429) {
          const left = due.length - i - 1;
          if (left) notes.push(`Rate-limited by Twelve Data; ${left} call(s) left for the next run`);
          break;
        }
      }
    }
    log.status = log.failed === 0 ? "ok" : log.resolved > 0 ? "partial" : "failed";
  } catch (e) {
    log.status = "failed";
    notes.push(`Run aborted: ${(e as Error).message}`);
  }

  log.note = notes.length ? notes.join("; ") : null;
  await opts.store.logRun(log);
  return log;
}
