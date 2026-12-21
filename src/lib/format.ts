import type { Prediction } from "./data";

const TZ = "America/Toronto";

export const currencyOf = (exchange: string) => (exchange.startsWith("TSX") ? "CAD" : "USD");

export function money(v: number, exchange: string) {
  const c = currencyOf(exchange);
  return `${c === "CAD" ? "C$" : "US$"}${v.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "02 Dec 2026, 10:14 a.m. ET" — always Toronto time. */
export function dateTime(iso: string) {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-CA", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  return `${date}, ${time} ET`;
}

/** Full timestamp with seconds and offset, for the audit trail. */
export function exactTime(iso: string) {
  return new Date(iso).toLocaleString("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
}

export function day(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" });
}

export const pct = (v: number | null, signed = true) =>
  v == null ? "—" : `${signed && v > 0 ? "+" : ""}${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}%`;

/** One plain sentence stating the call. */
export function claim(p: Prediction) {
  const by = `by ${day(p.deadline)}`;
  switch (p.prediction_type) {
    case "direction":
      return `${p.direction === "up" ? "Higher" : "Lower"} than ${money(p.price_at_call, p.exchange)} at close ${by}`;
    case "target_price":
      return `${p.direction === "up" ? "Reaches" : "Falls to"} ${money(p.target_price!, p.exchange)} ${by}`;
    case "vs_benchmark":
      return `${p.direction === "up" ? "Beats" : "Trails"} ${p.benchmark} ${by}`;
  }
}

export type Result = "correct" | "wrong" | "open";
export const resultOf = (p: Prediction): Result => (!p.outcome ? "open" : p.outcome.correct ? "correct" : "wrong");

/** Calendar date of the call in Toronto (YYYY-MM-DD). */
export const callDate = (p: Prediction) =>
  p.claimed_call_date ?? new Date(p.created_at).toLocaleDateString("en-CA", { timeZone: TZ });
