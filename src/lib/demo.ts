/**
 * DEVELOPMENT-ONLY sample data, for designing pages before real calls exist.
 * Never active in a production build: the flag requires NODE_ENV !== "production" AND DEMO_DATA=1,
 * and every page shows a "Demo data" banner while it is on.
 */
import type { AuditEntry, Prediction } from "./data";
import type { DailyBar } from "./scoring";

export const DEMO = process.env.NODE_ENV !== "production" && process.env.DEMO_DATA === "1";

type Seed = [string, string, Prediction["prediction_type"], "up" | "down", number, number | null, string, string, number, string, boolean | null, number?, number?];
// ticker, exchange, type, dir, price, target, created, deadline, conf, thesis, correct(null=open), stockRet, benchRet
const SEEDS: Seed[] = [
  ["RY", "TSX", "target_price", "up", 176.25, 190, "2026-12-19T16:48:00Z", "2027-03-31", 65, "Rate cuts lift loan growth; buyback restarts in Q1.", null],
  ["SHOP", "TSX", "vs_benchmark", "up", 212.4, null, "2026-12-02T15:14:00Z", "2026-12-18", 70, "Holiday GMV beat plus margin expansion not yet priced in.", true, 6.2, 1.1],
  ["NVDA", "NASDAQ", "direction", "down", 148.1, null, "2026-11-18T19:02:00Z", "2026-12-15", 60, "Expected a guidance reset on data-centre order timing.", false, 4.1, 1.6],
  ["CNQ", "TSX", "direction", "up", 44.8, null, "2026-11-10T15:30:00Z", "2026-12-10", 55, "Oil inventories drawing faster than consensus.", false, -2.3, 0.9],
  ["AAPL", "NASDAQ", "vs_benchmark", "down", 231.5, null, "2026-11-04T14:40:00Z", "2026-12-04", 75, "Services growth slowing into a tough comp.", true, -1.8, 2.2],
  ["TD", "TSX", "target_price", "up", 82.1, 86, "2026-10-28T14:05:00Z", "2026-12-01", 80, "Fine resolution removes overhang; multiple re-rates.", true, 5.4, 1.3],
  ["MSFT", "NASDAQ", "direction", "up", 418.0, null, "2026-10-20T13:50:00Z", "2026-11-28", 90, "Azure re-accelerates on capacity coming online.", true, 3.1, 2.0],
  ["ENB", "TSX", "direction", "up", 58.3, null, "2026-12-15T15:00:00Z", "2027-02-26", 60, "Rate-sensitive yield names catch a bid as bonds rally.", null],
];

export function demoRecord(): Prediction[] {
  const r = SEEDS.map((s, i): Prediction => {
    const [ticker, exchange, type, dir, price, target, created, deadline, conf, thesis, correct, sr, br] = s;
    const tsx = exchange.startsWith("TSX");
    return {
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      created_at: created,
      ticker,
      exchange,
      price_at_call: price,
      benchmark: tsx ? "XIC.TO" : "SPY",
      benchmark_price_at_call: tsx ? 38.2 : 598.1,
      prediction_type: type,
      direction: dir,
      target_price: target,
      deadline,
      confidence_pct: conf,
      thesis,
      kill_criteria: "Closes 8% against the call, or the thesis catalyst is cancelled.",
      status: correct == null ? "open" : "resolved",
      is_unverified: false,
      claimed_call_date: null,
      outcome:
        correct == null
          ? null
          : {
              resolved_at: `${deadline}T22:31:00Z`,
              close_on_deadline: Math.round(price * (1 + sr! / 100) * 100) / 100,
              close_date: deadline,
              stock_return_pct: sr!,
              benchmark_return_pct: br!,
              excess_return_pct: Math.round((sr! - br!) * 100) / 100,
              correct,
            },
    };
  });
  r.push({
    ...r[3],
    id: "00000000-0000-4000-8000-000000000099",
    ticker: "BN",
    created_at: "2026-12-18T15:00:00Z",
    is_unverified: true,
    claimed_call_date: "2026-06-01",
    deadline: "2026-09-30",
    thesis: "Pre-launch call: asset-management fundraising beats.",
    status: "resolved",
    outcome: { ...r[3].outcome!, correct: true, close_date: "2026-09-30" },
  });
  return r;
}

export function demoAudit(id: string): AuditEntry[] {
  const p = demoRecord().find((x) => x.id === id);
  if (!p) return [];
  const { outcome, ...row } = p;
  const entries: AuditEntry[] = [
    { id: 1, at: p.created_at, table_name: "predictions", operation: "INSERT", old_values: null, new_values: { ...row, status: "open" }, db_role: "service_role" },
  ];
  if (outcome) {
    entries.push(
      { id: 2, at: outcome.resolved_at, table_name: "outcomes", operation: "INSERT", old_values: null, new_values: { prediction_id: p.id, ...outcome }, db_role: "service_role" },
      { id: 3, at: outcome.resolved_at, table_name: "predictions", operation: "UPDATE", old_values: { ...row, status: "open" }, new_values: { ...row, status: "resolved" }, db_role: "service_role" },
    );
  }
  return entries;
}

export function demoPrices(start: string, end: string): DailyBar[] {
  const out: DailyBar[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const stop = new Date(`${end}T00:00:00Z`);
  let px = 100;
  let i = 0;
  while (d <= stop) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) {
      px *= 1 + Math.sin(i * 1.7) * 0.012 + 0.002;
      out.push({ date: d.toISOString().slice(0, 10), close: Math.round(px * 100) / 100, high: px * 1.01, low: px * 0.99 });
      i++;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
