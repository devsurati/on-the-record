/**
 * Live check of the Twelve Data integration + scoring on 3 sample tickers. Writes nothing.
 *
 *   npm run sample            (reads TWELVE_DATA_API_KEY from .env.local)
 *
 * For each ticker it fetches the live price, then scores three hypothetical calls
 * "made" on CALL_DATE with deadline DEADLINE, using the same code path as the cron job.
 * Uses ~4 API credits per ticker plus benchmarks; it paces itself for the Basic plan (8/min).
 */
import { scoreOne, type DuePrediction, type PriceSource } from "../src/lib/scoring-job";
import { dailyBars, instrumentFor, latestPrice, type Instrument } from "../src/lib/twelvedata";
import type { DailyBar } from "../src/lib/scoring";

const CALL_DATE = process.argv[2] ?? "2026-11-02";
const DEADLINE = process.argv[3] ?? "2026-12-18";

const SAMPLES = [
  { ticker: "SHOP", exchange: "TSX", benchmark: "XIC.TO" },
  { ticker: "RY", exchange: "TSX", benchmark: "XIC.TO" },
  { ticker: "AAPL", exchange: "NASDAQ", benchmark: "SPY" },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Cache + pace calls: Basic plan allows 8 credits/minute.
const cache = new Map<string, Promise<DailyBar[]>>();
let lastCall = 0;
async function paced<T>(f: () => Promise<T>): Promise<T> {
  const wait = lastCall + 8_000 - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  return f();
}
const prices: PriceSource = {
  dailyBars(i: Instrument, s, e, adj) {
    const k = `${i.symbol}|${i.mic}|${s}|${e}|${adj}`;
    if (!cache.has(k)) cache.set(k, paced(() => dailyBars(i, s, e, adj)));
    return cache.get(k)!;
  },
};

async function main() {
  console.log(`Sample calls made ${CALL_DATE}, deadline ${DEADLINE}\n`);
  for (const s of SAMPLES) {
    const cur = s.exchange.startsWith("TSX") ? "CAD" : "USD";
    try {
      const live = await paced(() => latestPrice(instrumentFor(s.ticker, s.exchange)));
      // Hypothetical price at call = that day's close (the real app uses the live price at insert).
      const callBars = await prices.dailyBars(instrumentFor(s.ticker, s.exchange), CALL_DATE, CALL_DATE, "none");
      if (!callBars[0]) throw new Error(`no bar on ${CALL_DATE}`);
      const callPrice = callBars[0].close;
      const benchI = s.benchmark === "SPY" ? { symbol: "SPY", mic: "ARCX" } : { symbol: "XIC", mic: "XTSE" };
      const benchCall = (await prices.dailyBars(benchI, CALL_DATE, CALL_DATE, "none"))[0];
      if (!benchCall) throw new Error(`no ${s.benchmark} bar on ${CALL_DATE}`);

      console.log(`${s.ticker} (${s.exchange}) live ${cur} ${live} | at call ${cur} ${callPrice} | ${s.benchmark} at call ${benchCall.close}`);
      const base: Omit<DuePrediction, "prediction_type" | "target_price"> = {
        id: "sample",
        ticker: s.ticker,
        exchange: s.exchange,
        benchmark: s.benchmark,
        direction: "up",
        price_at_call: callPrice,
        benchmark_price_at_call: benchCall.close,
        deadline: DEADLINE,
        created_at: `${CALL_DATE}T15:00:00Z`,
        claimed_call_date: CALL_DATE,
      };
      const cases: [string, DuePrediction][] = [
        ["direction up", { ...base, prediction_type: "direction", target_price: null }],
        ["target +5%", { ...base, prediction_type: "target_price", target_price: Math.round(callPrice * 105) / 100 }],
        ["beats benchmark", { ...base, prediction_type: "vs_benchmark", target_price: null }],
      ];
      for (const [label, p] of cases) {
        const o = await scoreOne(p, prices, new Map());
        console.log(
          `   ${label.padEnd(16)} ${o.correct ? "CORRECT" : "WRONG  "}  close ${o.close_on_deadline} on ${o.close_date}  stock ${o.stock_return_pct}%  bench ${o.benchmark_return_pct}%  excess ${o.excess_return_pct}%`,
        );
      }
    } catch (e) {
      console.log(`${s.ticker} (${s.exchange}) ERROR: ${(e as Error).message}`);
    }
    console.log();
  }
}

main();
