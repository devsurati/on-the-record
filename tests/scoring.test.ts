import { describe, expect, it } from "vitest";
import { closingBar, computeScorecard, scorePrediction, type DailyBar, type ScorablePrediction } from "../src/lib/scoring";

const bar = (date: string, close: number, high = close, low = close): DailyBar => ({ date, high, low, close });

// SHOP (TSX) called 2026-12-01 at 100, benchmark XIC.TO at 40. Deadline Sat 2026-12-12 -> uses Fri 12-11.
const stock = [bar("2026-12-01", 100, 103, 99), bar("2026-12-02", 104, 109, 101), bar("2026-12-10", 106, 107, 104), bar("2026-12-11", 108, 108.5, 106)];
const bench = [bar("2026-12-01", 40), bar("2026-12-02", 40.4), bar("2026-12-10", 41), bar("2026-12-11", 42)];

const base: ScorablePrediction = {
  prediction_type: "direction",
  direction: "up",
  price_at_call: 100,
  benchmark_price_at_call: 40,
  target_price: null,
  call_date: "2026-12-01",
  deadline: "2026-12-12",
};

describe("closingBar", () => {
  it("uses the last trading day on or before the deadline", () => {
    expect(closingBar(stock, "2026-12-12")?.date).toBe("2026-12-11");
    expect(closingBar(stock, "2026-12-10")?.date).toBe("2026-12-10");
  });
  it("refuses to reach far back (missing data is an error, not a guess)", () => {
    expect(closingBar(stock, "2026-12-31")).toBeNull();
    expect(closingBar([], "2026-12-12")).toBeNull();
  });
});

describe("scorePrediction", () => {
  it("direction up: correct when close > price at call, with returns", () => {
    const r = scorePrediction(base, stock, bench);
    expect(r).toEqual({
      ok: true,
      outcome: {
        close_on_deadline: 108,
        close_date: "2026-12-11",
        stock_return_pct: 8,
        benchmark_return_pct: 5,
        excess_return_pct: 3,
        correct: true,
      },
    });
  });

  it("direction down: wrong when the stock rose; unchanged counts as wrong", () => {
    const r = scorePrediction({ ...base, direction: "down" }, stock, bench);
    expect(r.ok && r.outcome.correct).toBe(false);
    const flat = scorePrediction({ ...base, price_at_call: 108 }, stock, bench);
    expect(flat.ok && flat.outcome.correct).toBe(false);
  });

  it("target up: correct if any daily HIGH after the call day reached the target, even if close did not", () => {
    const r = scorePrediction({ ...base, prediction_type: "target_price", target_price: 109 }, stock, bench);
    expect(r.ok && r.outcome.correct).toBe(true); // 12-02 high 109
    const miss = scorePrediction({ ...base, prediction_type: "target_price", target_price: 109.5 }, stock, bench);
    expect(miss.ok && miss.outcome.correct).toBe(false);
  });

  it("target: the call day's own high does not count", () => {
    const callDayOnly = [bar("2026-12-01", 100, 120, 99), bar("2026-12-11", 101, 102, 100)];
    const r = scorePrediction({ ...base, prediction_type: "target_price", target_price: 115 }, callDayOnly, bench);
    expect(r.ok && r.outcome.correct).toBe(false);
  });

  it("target down: uses daily LOWS", () => {
    const r = scorePrediction(
      { ...base, prediction_type: "target_price", direction: "down", target_price: 101 },
      stock,
      bench,
    );
    expect(r.ok && r.outcome.correct).toBe(true); // 12-02 low 101
  });

  it("vs_benchmark: up is correct when the stock beat the benchmark", () => {
    const up = scorePrediction({ ...base, prediction_type: "vs_benchmark" }, stock, bench);
    expect(up.ok && up.outcome.correct).toBe(true); // +8% vs +5%
    const down = scorePrediction({ ...base, prediction_type: "vs_benchmark", direction: "down" }, stock, bench);
    expect(down.ok && down.outcome.correct).toBe(false);
  });

  it("errors instead of guessing when the benchmark is missing that day", () => {
    const r = scorePrediction(base, stock, bench.slice(0, 3));
    expect(r.ok).toBe(false);
  });
});

describe("computeScorecard", () => {
  const calls = [
    { confidence_pct: 55, direction: "up" as const, correct: true, stock_return_pct: 4, benchmark_return_pct: 1, excess_return_pct: 3 },
    { confidence_pct: 58, direction: "down" as const, correct: false, stock_return_pct: 2, benchmark_return_pct: 1, excess_return_pct: 1 },
    { confidence_pct: 70, direction: "up" as const, correct: true, stock_return_pct: 6, benchmark_return_pct: 2, excess_return_pct: 4 },
    { confidence_pct: 90, direction: "down" as const, correct: true, stock_return_pct: -5, benchmark_return_pct: 1, excess_return_pct: -6 },
  ];

  it("hit rate, averages, call-adjusted excess", () => {
    const s = computeScorecard(calls);
    expect(s.total).toBe(4);
    expect(s.correct).toBe(3);
    expect(s.hitRate).toBe(75);
    expect(s.avgStockReturn).toBe(1.75);
    expect(s.avgBenchmarkReturn).toBe(1.25);
    expect(s.avgExcessReturn).toBe(0.5);
    // up: +3, down: -1, up: +4, down: +6  -> 12/4
    expect(s.avgCallExcessReturn).toBe(3);
  });

  it("Brier score", () => {
    // (0.55-1)^2 + (0.58-0)^2 + (0.70-1)^2 + (0.90-1)^2 = 0.2025+0.3364+0.09+0.01 = 0.6389 / 4
    expect(computeScorecard(calls).brier).toBe(0.1597);
  });

  it("calibration buckets: predicted vs actual", () => {
    const c = computeScorecard(calls).calibration;
    expect(c.map((b) => b.label)).toEqual(["50-59", "60-69", "70-79", "80-89", "90-99"]);
    expect(c[0]).toMatchObject({ count: 2, avgConfidence: 56.5, hitRate: 50 });
    expect(c[1]).toMatchObject({ count: 0, avgConfidence: null, hitRate: null });
    expect(c[2]).toMatchObject({ count: 1, avgConfidence: 70, hitRate: 100 });
    expect(c[4]).toMatchObject({ count: 1, avgConfidence: 90, hitRate: 100 });
  });

  it("empty record", () => {
    const s = computeScorecard([]);
    expect(s.total).toBe(0);
    expect(s.hitRate).toBeNull();
    expect(s.brier).toBeNull();
  });
});
