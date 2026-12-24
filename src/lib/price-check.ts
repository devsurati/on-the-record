/**
 * Read-only check of the price source + scoring for one ticker. Writes nothing.
 * Scores three hypothetical "up" calls made at the close on `callDate`, using the cron job's own code.
 * Uses at most ~8 Twelve Data credits (the Basic plan's per-minute limit), so check one ticker a minute.
 */
import { scoreOne, type DuePrediction, type PriceSource } from "./scoring-job";
import { benchmarkFor } from "./prediction-input";
import { BENCHMARK_INSTRUMENT, instrumentFor, type Instrument } from "./twelvedata";
import type { DailyBar } from "./scoring";

export async function checkTicker(
  t: { ticker: string; exchange: string; callDate: string; deadline: string },
  source: PriceSource & { latest(i: Instrument): Promise<number> },
) {
  const cache = new Map<string, Promise<DailyBar[]>>();
  const prices: PriceSource = {
    dailyBars(i, s, e, adj) {
      const k = [i.symbol, i.mic, s, e, adj].join("|");
      if (!cache.has(k)) cache.set(k, source.dailyBars(i, s, e, adj));
      return cache.get(k)!;
    },
  };
  const closeOnCallDate = async (i: Instrument) => {
    const bar = (await prices.dailyBars(i, t.callDate, t.callDate, "none"))[0];
    if (!bar) throw new Error(`No ${i.symbol} bar on ${t.callDate}`);
    return bar.close;
  };

  const benchmark = benchmarkFor(t.exchange);
  const stock = instrumentFor(t.ticker, t.exchange);
  const livePrice = await source.latest(stock);
  const priceAtCall = await closeOnCallDate(stock);
  const benchmarkAtCall = await closeOnCallDate(BENCHMARK_INSTRUMENT[benchmark]);

  const base: Omit<DuePrediction, "prediction_type" | "target_price"> = {
    id: "sample",
    ticker: t.ticker,
    exchange: t.exchange,
    benchmark,
    direction: "up",
    price_at_call: priceAtCall,
    benchmark_price_at_call: benchmarkAtCall,
    deadline: t.deadline,
    created_at: `${t.callDate}T15:00:00Z`,
    claimed_call_date: t.callDate,
  };
  const cases: Pick<DuePrediction, "prediction_type" | "target_price">[] = [
    { prediction_type: "direction", target_price: null },
    { prediction_type: "target_price", target_price: Math.round(priceAtCall * 105) / 100 },
    { prediction_type: "vs_benchmark", target_price: null },
  ];
  const results = [];
  for (const c of cases) {
    const outcome = await scoreOne({ ...base, ...c }, prices, new Map());
    results.push({ ...c, ...outcome });
  }
  return { ...t, livePrice, priceAtCall, benchmark, benchmarkAtCall, results };
}
