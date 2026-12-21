/**
 * Scoring math. Pure functions, no I/O: the daily job (Phase 2) fetches prices and calls these.
 * Rule of the house: if the data needed is missing, return an error. Never guess a price.
 */

export type PredictionType = "direction" | "target_price" | "vs_benchmark";
export type Direction = "up" | "down";

export interface ScorablePrediction {
  prediction_type: PredictionType;
  direction: Direction;
  price_at_call: number;
  benchmark_price_at_call: number;
  target_price: number | null;
  /** Calendar date of the call in America/Toronto (YYYY-MM-DD). */
  call_date: string;
  /** YYYY-MM-DD */
  deadline: string;
}

/** One daily bar from the data provider (official session values). */
export interface DailyBar {
  date: string; // YYYY-MM-DD, exchange-local trading day
  high: number;
  low: number;
  close: number;
}

export interface Outcome {
  close_on_deadline: number;
  close_date: string;
  stock_return_pct: number;
  benchmark_return_pct: number;
  excess_return_pct: number;
  correct: boolean;
}

export type ScoreResult = { ok: true; outcome: Outcome } | { ok: false; error: string };

/** A deadline that falls on a weekend/holiday uses the last trading day before it, but never one older than this. */
export const MAX_DAYS_BACK_FOR_CLOSE = 6;

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;
const pct = (from: number, to: number) => ((to - from) / from) * 100;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The bar used for "close on the deadline": the deadline itself or the last trading day before it. */
export function closingBar(bars: DailyBar[], deadline: string): DailyBar | null {
  let best: DailyBar | null = null;
  for (const b of bars) {
    if (b.date <= deadline && (!best || b.date > best.date)) best = b;
  }
  if (!best || daysBetween(best.date, deadline) > MAX_DAYS_BACK_FOR_CLOSE) return null;
  return best;
}

export function scorePrediction(
  p: ScorablePrediction,
  stockBars: DailyBar[],
  benchmarkBars: DailyBar[],
): ScoreResult {
  const stockClose = closingBar(stockBars, p.deadline);
  if (!stockClose) return { ok: false, error: `No stock close on or shortly before ${p.deadline}` };

  // The benchmark trades on the same exchange calendar, so it must have a bar for the same day.
  const benchClose = benchmarkBars.find((b) => b.date === stockClose.date);
  if (!benchClose) return { ok: false, error: `No benchmark close for ${stockClose.date}` };

  const stockRet = pct(p.price_at_call, stockClose.close);
  const benchRet = pct(p.benchmark_price_at_call, benchClose.close);
  const excess = stockRet - benchRet;

  let correct: boolean;
  switch (p.prediction_type) {
    case "direction":
      // Exactly unchanged counts as wrong.
      correct = p.direction === "up" ? stockClose.close > p.price_at_call : stockClose.close < p.price_at_call;
      break;

    case "target_price": {
      if (p.target_price == null) return { ok: false, error: "target_price prediction without a target" };
      // Only full sessions AFTER the call day count: the call day's high/low may have happened before the call.
      const window = stockBars.filter((b) => b.date > p.call_date && b.date <= p.deadline);
      if (window.length === 0) return { ok: false, error: "No trading days between call and deadline" };
      correct =
        p.direction === "up"
          ? window.some((b) => b.high >= p.target_price!)
          : window.some((b) => b.low <= p.target_price!);
      break;
    }

    case "vs_benchmark":
      correct = p.direction === "up" ? excess > 0 : excess < 0;
      break;
  }

  return {
    ok: true,
    outcome: {
      close_on_deadline: stockClose.close,
      close_date: stockClose.date,
      stock_return_pct: round4(stockRet),
      benchmark_return_pct: round4(benchRet),
      excess_return_pct: round4(excess),
      correct,
    },
  };
}

// ---------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------

export interface ScoredCall {
  confidence_pct: number;
  direction: Direction;
  correct: boolean;
  stock_return_pct: number;
  benchmark_return_pct: number;
  excess_return_pct: number;
}

export interface CalibrationBucket {
  label: string; // "50-59"
  min: number;
  max: number;
  count: number;
  avgConfidence: number | null; // predicted hit rate, %
  hitRate: number | null; // actual hit rate, %
}

export interface Scorecard {
  total: number;
  correct: number;
  hitRate: number | null;
  avgStockReturn: number | null;
  avgBenchmarkReturn: number | null;
  /** Raw stock-minus-benchmark, averaged. */
  avgExcessReturn: number | null;
  /** Excess return as if each call were acted on: long for "up" calls, short for "down" calls. */
  avgCallExcessReturn: number | null;
  /** Mean of (confidence - outcome)^2; 0 is perfect, 0.25 is always saying 50%. */
  brier: number | null;
  calibration: CalibrationBucket[];
}

const BUCKETS: [number, number][] = [
  [50, 59],
  [60, 69],
  [70, 79],
  [80, 89],
  [90, 99],
];

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r = (n: number | null, d = 2) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

/** Callers must pass only verified (is_unverified = false), resolved calls. */
export function computeScorecard(calls: ScoredCall[]): Scorecard {
  const n = calls.length;
  const correct = calls.filter((c) => c.correct).length;

  const calibration = BUCKETS.map(([min, max]) => {
    const inB = calls.filter((c) => c.confidence_pct >= min && c.confidence_pct <= max);
    return {
      label: `${min}-${max}`,
      min,
      max,
      count: inB.length,
      avgConfidence: r(mean(inB.map((c) => c.confidence_pct)), 1),
      hitRate: inB.length ? r((inB.filter((c) => c.correct).length / inB.length) * 100, 1) : null,
    };
  });

  return {
    total: n,
    correct,
    hitRate: n ? r((correct / n) * 100, 1) : null,
    avgStockReturn: r(mean(calls.map((c) => c.stock_return_pct))),
    avgBenchmarkReturn: r(mean(calls.map((c) => c.benchmark_return_pct))),
    avgExcessReturn: r(mean(calls.map((c) => c.excess_return_pct))),
    avgCallExcessReturn: r(mean(calls.map((c) => (c.direction === "up" ? 1 : -1) * c.excess_return_pct))),
    brier: r(mean(calls.map((c) => (c.confidence_pct / 100 - (c.correct ? 1 : 0)) ** 2)), 4),
    calibration,
  };
}
