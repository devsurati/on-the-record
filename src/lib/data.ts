/**
 * Public, read-only data access. Uses the anon key (RLS: select only), so nothing here can write.
 * Results are cached briefly and tagged "record"; the scoring job and the admin form invalidate the tag.
 */
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { computeScorecard, type DailyBar, type Scorecard } from "./scoring";
import { addDays, dailyBars, instrumentFor } from "./twelvedata";
import { DEMO, demoAudit, demoPrices, demoRecord } from "./demo";

export const RECORD_TAG = "record";

export interface Prediction {
  id: string;
  created_at: string;
  ticker: string;
  exchange: string;
  price_at_call: number;
  benchmark: string;
  benchmark_price_at_call: number;
  prediction_type: "direction" | "target_price" | "vs_benchmark";
  direction: "up" | "down";
  target_price: number | null;
  deadline: string;
  confidence_pct: number;
  thesis: string;
  kill_criteria: string;
  status: "open" | "resolved";
  is_unverified: boolean;
  claimed_call_date: string | null;
  outcome: Outcome | null;
}

export interface Outcome {
  resolved_at: string;
  close_on_deadline: number;
  close_date: string;
  stock_return_pct: number;
  benchmark_return_pct: number;
  excess_return_pct: number;
  correct: boolean;
}

export interface AuditEntry {
  id: number;
  at: string;
  table_name: string;
  operation: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  db_role: string;
}

export interface ScoringRun {
  id: number;
  started_at: string;
  status: string;
  due_count: number;
  resolved: number;
  failed: number;
  note: string | null;
}

function anon() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set");
  return createClient(url, key, { auth: { persistSession: false } });
}

const n = (v: unknown) => (v == null ? null : Number(v));

function normalize(row: Record<string, unknown>): Prediction {
  const o = (Array.isArray(row.outcomes) ? row.outcomes[0] : row.outcomes) as Record<string, unknown> | null | undefined;
  return {
    ...(row as unknown as Prediction),
    price_at_call: Number(row.price_at_call),
    benchmark_price_at_call: Number(row.benchmark_price_at_call),
    target_price: n(row.target_price),
    outcome: o
      ? {
          resolved_at: String(o.resolved_at),
          close_on_deadline: Number(o.close_on_deadline),
          close_date: String(o.close_date),
          stock_return_pct: Number(o.stock_return_pct),
          benchmark_return_pct: Number(o.benchmark_return_pct),
          excess_return_pct: Number(o.excess_return_pct),
          correct: Boolean(o.correct),
        }
      : null,
  };
}

/** Every prediction with its outcome, newest first. The record is small; filtering happens in the page. */
export async function getRecord(): Promise<Prediction[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(RECORD_TAG);
  if (DEMO) return demoRecord();

  const { data, error } = await anon()
    .from("predictions")
    .select("*, outcomes(*)")
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load predictions: ${error.message}`);
  return (data ?? []).map(normalize);
}

export async function getPrediction(id: string): Promise<Prediction | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await getRecord()).find((p) => p.id === id) ?? null;
}

export async function getAudit(id: string): Promise<AuditEntry[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(RECORD_TAG);
  if (DEMO) return demoAudit(id);

  const { data, error } = await anon()
    .from("audit_log")
    .select("id, at, table_name, operation, old_values, new_values, db_role")
    .eq("row_id", id)
    .order("id", { ascending: true });
  if (error) throw new Error(`Could not load audit log: ${error.message}`);
  return (data ?? []) as AuditEntry[];
}

export async function getLastRun(): Promise<ScoringRun | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(RECORD_TAG);
  if (DEMO) return { id: 1, started_at: new Date().toISOString(), status: "ok", due_count: 0, resolved: 0, failed: 0, note: null };

  const { data, error } = await anon()
    .from("scoring_runs")
    .select("id, started_at, status, due_count, resolved, failed, note")
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not load scoring runs: ${error.message}`);
  return (data?.[0] as ScoringRun) ?? null;
}

/** Scorecard over verified, resolved calls only. Unverified (pre-launch) calls never count. */
export function scorecardFor(record: Prediction[]): Scorecard {
  return computeScorecard(
    record
      .filter((p) => !p.is_unverified && p.outcome)
      .map((p) => ({
        confidence_pct: p.confidence_pct,
        direction: p.direction,
        correct: p.outcome!.correct,
        stock_return_pct: p.outcome!.stock_return_pct,
        benchmark_return_pct: p.outcome!.benchmark_return_pct,
        excess_return_pct: p.outcome!.excess_return_pct,
      })),
  );
}

/** Daily closes from the call date to the deadline (or today, if earlier). Null when unavailable. */
export async function getPriceSeries(ticker: string, exchange: string, start: string, end: string): Promise<DailyBar[] | null> {
  "use cache";
  cacheLife("hours");
  if (DEMO) return demoPrices(start, end);
  try {
    return await dailyBars(instrumentFor(ticker, exchange), addDays(start, -3), end, "splits");
  } catch {
    return null;
  }
}
