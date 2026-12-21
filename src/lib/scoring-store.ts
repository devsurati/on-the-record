import type { SupabaseClient } from "@supabase/supabase-js";
import type { DuePrediction, PriceSource, RunLog, ScoringStore } from "./scoring-job";
import type { Outcome } from "./scoring";
import { dailyBars } from "./twelvedata";

const DUE_COLUMNS =
  "id,ticker,exchange,benchmark,prediction_type,direction,price_at_call,benchmark_price_at_call,target_price,deadline,created_at,claimed_call_date";

export function supabaseScoringStore(db: SupabaseClient): ScoringStore {
  return {
    async listDue(today) {
      const { data, error } = await db
        .from("predictions")
        .select(DUE_COLUMNS)
        .eq("status", "open")
        .lte("deadline", today)
        .order("deadline", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw new Error(`listDue: ${error.message}`);
      return (data ?? []) as DuePrediction[];
    },
    async insertOutcome(predictionId: string, o: Outcome) {
      const { error } = await db.from("outcomes").insert({ prediction_id: predictionId, ...o });
      if (error) throw new Error(`insertOutcome: ${error.message}`);
    },
    async logRun(run: RunLog) {
      const { error } = await db.from("scoring_runs").insert(run);
      if (error) throw new Error(`logRun: ${error.message}`);
    },
  };
}

export const twelveDataPrices: PriceSource = {
  dailyBars: (i, start, end, adjust) => dailyBars(i, start, end, adjust),
};
