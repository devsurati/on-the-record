/**
 * Validates the admin form. Mirrors the database's checks so mistakes are caught before the
 * confirmation screen; the database still enforces everything on its own.
 * Note there is no price field: the price is always fetched by the server.
 */

export const EXCHANGES = ["TSX", "TSXV", "NYSE", "NASDAQ", "NYSE American", "NYSE Arca"] as const;
export const TYPES = ["direction", "target_price", "vs_benchmark"] as const;
export const THESIS_MAX = 280;
export const KILL_MAX = 1000;

export interface PredictionFields {
  ticker: string;
  exchange: string;
  prediction_type: string;
  direction: string;
  target_price: string;
  deadline: string;
  confidence_pct: string;
  thesis: string;
  kill_criteria: string;
  is_unverified: boolean;
  claimed_call_date: string;
}

export interface PredictionInput {
  ticker: string;
  exchange: (typeof EXCHANGES)[number];
  benchmark: "XIC.TO" | "SPY";
  prediction_type: (typeof TYPES)[number];
  direction: "up" | "down";
  target_price: number | null;
  deadline: string;
  confidence_pct: number;
  thesis: string;
  kill_criteria: string;
  is_unverified: boolean;
  claimed_call_date: string | null;
}

export type ParseResult = { ok: true; value: PredictionInput } | { ok: false; errors: Partial<Record<keyof PredictionFields, string>> };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

export const benchmarkFor = (exchange: string): "XIC.TO" | "SPY" => (exchange.startsWith("TSX") ? "XIC.TO" : "SPY");

/** `today` is the current date in America/Toronto (YYYY-MM-DD). */
export function parsePredictionInput(f: PredictionFields, today: string): ParseResult {
  const errors: Partial<Record<keyof PredictionFields, string>> = {};

  const ticker = f.ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.\-]{1,12}$/.test(ticker)) errors.ticker = "Use the exchange symbol, e.g. SHOP or BRK.B (letters, digits, . or -).";

  if (!(EXCHANGES as readonly string[]).includes(f.exchange)) errors.exchange = "Pick an exchange.";
  if (!(TYPES as readonly string[]).includes(f.prediction_type)) errors.prediction_type = "Pick a prediction type.";
  if (f.direction !== "up" && f.direction !== "down") errors.direction = "Pick up or down.";

  let target: number | null = null;
  if (f.prediction_type === "target_price") {
    target = Number(f.target_price);
    if (!f.target_price.trim() || !Number.isFinite(target) || target <= 0) errors.target_price = "Enter a target price above 0.";
    else target = Math.round(target * 1e4) / 1e4;
  }

  const confidence = Number(f.confidence_pct);
  if (!Number.isInteger(confidence) || confidence < 50 || confidence > 99) errors.confidence_pct = "Confidence must be a whole number from 50 to 99.";

  const thesis = f.thesis.trim();
  if (!thesis) errors.thesis = "Write the thesis.";
  else if ([...thesis].length > THESIS_MAX) errors.thesis = `Keep the thesis to ${THESIS_MAX} characters.`;

  const kill = f.kill_criteria.trim();
  if (!kill) errors.kill_criteria = "Say what would prove you wrong.";
  else if (kill.length > KILL_MAX) errors.kill_criteria = `Keep kill criteria under ${KILL_MAX} characters.`;

  let claimed: string | null = null;
  if (f.is_unverified) {
    claimed = f.claimed_call_date.trim();
    if (!validDate(claimed)) errors.claimed_call_date = "Enter the date the call was originally made.";
    else if (claimed >= today) errors.claimed_call_date = "A pre-launch call must have been made before today.";
  }

  const deadline = f.deadline.trim();
  if (!validDate(deadline)) errors.deadline = "Enter a deadline date.";
  else if (!f.is_unverified && deadline <= today) errors.deadline = "The deadline must be after today (Toronto time).";
  else if (f.is_unverified && claimed && deadline <= claimed) errors.deadline = "The deadline must be after the claimed call date.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ticker,
      exchange: f.exchange as PredictionInput["exchange"],
      benchmark: benchmarkFor(f.exchange),
      prediction_type: f.prediction_type as PredictionInput["prediction_type"],
      direction: f.direction as "up" | "down",
      target_price: target,
      deadline,
      confidence_pct: confidence,
      thesis,
      kill_criteria: kill,
      is_unverified: f.is_unverified,
      claimed_call_date: claimed,
    },
  };
}

/** A target must sit on the right side of the price at call; checked once the server has the price. */
export function targetError(v: PredictionInput, price: number): string | null {
  if (v.prediction_type !== "target_price" || v.target_price == null) return null;
  if (v.direction === "up" && v.target_price <= price) return `An "up" target must be above the price at call (${price}).`;
  if (v.direction === "down" && v.target_price >= price) return `A "down" target must be below the price at call (${price}).`;
  return null;
}
