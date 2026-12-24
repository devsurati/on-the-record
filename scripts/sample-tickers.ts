/**
 * Live check of Twelve Data + scoring on 3 sample tickers. Writes nothing.
 *
 *   npm run sample [callDate] [deadline]     (reads TWELVE_DATA_API_KEY from .env.local)
 *
 * On the deployed site, /api/check/prices runs the same check for one ticker.
 */
import { checkTicker } from "../src/lib/price-check";
import { dailyBars, latestPrice } from "../src/lib/twelvedata";

const callDate = process.argv[2] ?? "2026-11-02";
const deadline = process.argv[3] ?? "2026-12-18";
const SAMPLES = [
  { ticker: "SHOP", exchange: "TSX" },
  { ticker: "RY", exchange: "TSX" },
  { ticker: "AAPL", exchange: "NASDAQ" },
];

async function main() {
  for (const [i, s] of SAMPLES.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 61_000)); // Basic plan: 8 credits a minute
    try {
      console.log(JSON.stringify(await checkTicker({ ...s, callDate, deadline }, { latest: latestPrice, dailyBars }), null, 2));
    } catch (e) {
      console.log(`${s.ticker} (${s.exchange}) ERROR: ${(e as Error).message}`);
    }
  }
}

main();
