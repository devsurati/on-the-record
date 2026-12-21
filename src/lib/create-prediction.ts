/**
 * The one path by which a prediction is created. Storage, prices and the viewer are injected so the
 * exact same logic runs in the server action and in tests against real Postgres.
 *
 * Order matters: owner check -> validate -> fetch prices (server) -> duplicate guard -> insert.
 */
import { addDays, BENCHMARK_INSTRUMENT, instrumentFor, type Instrument } from "./twelvedata";
import { parsePredictionInput, targetError, type PredictionFields, type PredictionInput } from "./prediction-input";
import type { DailyBar } from "./scoring";
import type { Viewer } from "./supabase/server";

export interface CreateDeps {
  viewer: Viewer;
  today: string; // America/Toronto
  prices: {
    latest(i: Instrument): Promise<number>;
    dailyBars(i: Instrument, start: string, end: string, adjust: "splits" | "none"): Promise<DailyBar[]>;
  };
  store: {
    /** Same call (ticker, type, direction, target, deadline, thesis) saved in the last few minutes? */
    recentDuplicate(v: PredictionInput): Promise<string | null>;
    insert(row: PredictionInput & { price_at_call: number; benchmark_price_at_call: number }): Promise<string>;
  };
}

export type ReviewResult =
  | { ok: true; value: PredictionInput; price: number; benchmarkPrice: number; priceNote: string }
  | { ok: false; error?: string; fieldErrors?: Partial<Record<keyof PredictionFields, string>> };

export type CreateResult = { ok: true; id: string } | { ok: false; error?: string; fieldErrors?: Partial<Record<keyof PredictionFields, string>> };

/** Raw close on (or the last trading day before) `date`. */
async function closeOn(deps: CreateDeps, i: Instrument, date: string): Promise<number> {
  const bars = await deps.prices.dailyBars(i, addDays(date, -7), date, "none");
  const bar = [...bars].reverse().find((b) => b.date <= date);
  if (!bar) throw new Error(`No ${i.symbol} close on or before ${date}`);
  return bar.close;
}

/** Validates and prices the call without saving it. Used for the confirmation screen and again at save. */
export async function reviewPrediction(fields: PredictionFields, deps: CreateDeps): Promise<ReviewResult> {
  if (deps.viewer.kind !== "owner") return { ok: false, error: "Only the site owner can add predictions." };

  const parsed = parsePredictionInput(fields, deps.today);
  if (!parsed.ok) return { ok: false, fieldErrors: parsed.errors };
  const v = parsed.value;

  let price: number, benchmarkPrice: number, priceNote: string;
  try {
    const stock = instrumentFor(v.ticker, v.exchange);
    const bench = BENCHMARK_INSTRUMENT[v.benchmark];
    if (v.is_unverified) {
      price = await closeOn(deps, stock, v.claimed_call_date!);
      benchmarkPrice = await closeOn(deps, bench, v.claimed_call_date!);
      priceNote = `Official close on or before ${v.claimed_call_date}`;
    } else {
      price = await deps.prices.latest(stock);
      benchmarkPrice = await deps.prices.latest(bench);
      priceNote = "Latest price from Twelve Data";
    }
  } catch (e) {
    return { ok: false, error: `Couldn't get a price for ${v.ticker} on ${v.exchange}: ${(e as Error).message}` };
  }

  const te = targetError(v, price);
  if (te) return { ok: false, fieldErrors: { target_price: te } };
  return { ok: true, value: v, price, benchmarkPrice, priceNote };
}

export async function createPrediction(fields: PredictionFields, deps: CreateDeps): Promise<CreateResult> {
  // Re-validate and re-price at save time: the price on the confirmation screen is only a preview.
  const r = await reviewPrediction(fields, deps);
  if (!r.ok) return r;

  const dup = await deps.store.recentDuplicate(r.value);
  if (dup) return { ok: false, error: `This exact call was already saved a moment ago (id ${dup}). Not saving it twice.` };

  try {
    const id = await deps.store.insert({ ...r.value, price_at_call: r.price, benchmark_price_at_call: r.benchmarkPrice });
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: `The database refused the call: ${(e as Error).message}` };
  }
}
