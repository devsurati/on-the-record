import { NextResponse, type NextRequest } from "next/server";
import { hasCronSecret } from "@/lib/cron-auth";
import { checkTicker } from "@/lib/price-check";
import { dailyBars, latestPrice } from "@/lib/twelvedata";

export const maxDuration = 60;

/** Read-only price + scoring check for one ticker: ?ticker=RY&exchange=TSX&call=2026-11-02&deadline=2026-12-18 */
export async function GET(req: NextRequest) {
  if (!hasCronSecret(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const [ticker, exchange, callDate, deadline] = ["ticker", "exchange", "call", "deadline"].map((k) => q.get(k));
  if (!ticker || !exchange || !callDate || !deadline) {
    return NextResponse.json({ error: "ticker, exchange, call and deadline are required" }, { status: 400 });
  }
  try {
    return NextResponse.json(await checkTicker({ ticker, exchange, callDate, deadline }, { latest: latestPrice, dailyBars }));
  } catch (e) {
    return NextResponse.json({ ticker, exchange, error: (e as Error).message }, { status: 502 });
  }
}
