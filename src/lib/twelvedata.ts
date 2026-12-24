import type { DailyBar } from "./scoring";

/**
 * Twelve Data client. Server only: the API key never reaches the browser.
 * Every failure throws a TwelveDataError. Callers never substitute a guessed price.
 */

const BASE = "https://api.twelvedata.com";

/** Exchange (as stored on a prediction) -> ISO 10383 MIC that Twelve Data accepts as `mic_code`. */
export const MIC: Record<string, string> = {
  TSX: "XTSE",
  TSXV: "XTSX",
  NYSE: "XNYS",
  NASDAQ: "XNAS",
  "NYSE American": "XASE",
  "NYSE Arca": "ARCX",
};

/** Benchmarks, as Twelve Data instruments. */
export const BENCHMARK_INSTRUMENT: Record<string, Instrument> = {
  "XIC.TO": { symbol: "XIC", mic: "XTSE" },
  SPY: { symbol: "SPY", mic: "ARCX" },
};

export interface Instrument {
  symbol: string;
  mic: string;
}

export class TwelveDataError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
  ) {
    super(message);
    this.name = "TwelveDataError";
  }
}

export function instrumentFor(ticker: string, exchange: string): Instrument {
  const mic = MIC[exchange];
  if (!mic) throw new TwelveDataError(`Unsupported exchange: ${exchange}`);
  return { symbol: ticker, mic };
}

/**
 * NASDAQ stocks are filed under tier codes (XNGS, XNMS, XNCM), not the parent XNAS, so ask for them by
 * exchange name. Every other market we support matches its MIC exactly.
 */
function venue(i: Instrument): Record<string, string> {
  return i.mic === "XNAS" ? { exchange: "NASDAQ" } : { mic_code: i.mic };
}

function apiKey(): string {
  const k = process.env.TWELVE_DATA_API_KEY;
  if (!k) throw new TwelveDataError("TWELVE_DATA_API_KEY is not set");
  return k;
}

async function get<T>(path: string, params: Record<string, string>, fetchImpl: typeof fetch = fetch): Promise<T> {
  const url = `${BASE}${path}?${new URLSearchParams(params)}`;
  const key = apiKey();
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: { Authorization: `apikey ${key}` }, cache: "no-store" });
  } catch (e) {
    throw new TwelveDataError(`Network error calling ${path}: ${(e as Error).message}`);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new TwelveDataError(`Non-JSON response from ${path} (HTTP ${res.status})`, res.status);
  }
  const b = body as { status?: string; code?: number; message?: string };
  if (!res.ok || b.status === "error") {
    throw new TwelveDataError(`${path}: ${b.message ?? `HTTP ${res.status}`}`, b.code ?? res.status);
  }
  return body as T;
}

const num = (s: string | undefined, what: string): number => {
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) throw new TwelveDataError(`Bad ${what}: ${s}`);
  return n;
};

/** Latest trade price, for price_at_call at insert time. */
export async function latestPrice(i: Instrument, fetchImpl?: typeof fetch): Promise<number> {
  const r = await get<{ price: string }>("/price", { symbol: i.symbol, ...venue(i), dp: "4" }, fetchImpl);
  return num(r.price, `price for ${i.symbol}`);
}

/**
 * Daily bars (exchange-local dates), oldest first.
 * adjust: "splits" (Twelve Data's default) keeps a series comparable across a split; "none" is the raw tape.
 */
export async function dailyBars(
  i: Instrument,
  startDate: string,
  endDate: string,
  adjust: "splits" | "none" = "splits",
  fetchImpl?: typeof fetch,
): Promise<DailyBar[]> {
  const r = await get<{ values?: { datetime: string; high: string; low: string; close: string }[] }>(
    "/time_series",
    {
      symbol: i.symbol,
      ...venue(i),
      interval: "1day",
      start_date: startDate,
      // end_date is exclusive for some intervals; ask for one extra day and trim.
      end_date: addDays(endDate, 1),
      order: "asc",
      adjust,
      dp: "4",
    },
    fetchImpl,
  );
  return (r.values ?? [])
    .map((v) => ({
      date: v.datetime.slice(0, 10),
      high: num(v.high, "high"),
      low: num(v.low, "low"),
      close: num(v.close, "close"),
    }))
    .filter((b) => b.date >= startDate && b.date <= endDate);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
