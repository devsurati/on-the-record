"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getViewer } from "@/lib/supabase/server";
import { createPrediction, reviewPrediction, type CreateDeps, type ReviewResult } from "@/lib/create-prediction";
import type { PredictionFields, PredictionInput } from "@/lib/prediction-input";
import { dailyBars, latestPrice } from "@/lib/twelvedata";
import { torontoParts } from "@/lib/scoring-job";
import { RECORD_TAG } from "@/lib/data";
import { DEMO, demoPrices } from "@/lib/demo";

async function deps(): Promise<CreateDeps> {
  const viewer = DEMO ? ({ kind: "owner", userId: "demo", email: null } as const) : await getViewer();
  return {
    viewer,
    today: torontoParts(new Date()).date,
    prices: DEMO
      ? { latest: async () => 123.45, dailyBars: async (_i, s, e) => demoPrices(s, e) }
      : { latest: (i) => latestPrice(i), dailyBars: (i, s, e, a) => dailyBars(i, s, e, a) },
    store: {
      async recentDuplicate(v: PredictionInput) {
        const since = new Date(Date.now() - 10 * 60_000).toISOString();
        let q = createAdminClient()
          .from("predictions")
          .select("id")
          .eq("ticker", v.ticker)
          .eq("prediction_type", v.prediction_type)
          .eq("direction", v.direction)
          .eq("deadline", v.deadline)
          .eq("thesis", v.thesis)
          .gte("created_at", since)
          .limit(1);
        q = v.target_price == null ? q.is("target_price", null) : q.eq("target_price", v.target_price);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        return data?.[0]?.id ?? null;
      },
      async insert(row) {
        // Only these columns are sent. id, created_at and status are set by the database.
        const { data, error } = await createAdminClient()
          .from("predictions")
          .insert({
            ticker: row.ticker,
            exchange: row.exchange,
            price_at_call: row.price_at_call,
            benchmark: row.benchmark,
            benchmark_price_at_call: row.benchmark_price_at_call,
            prediction_type: row.prediction_type,
            direction: row.direction,
            target_price: row.target_price,
            deadline: row.deadline,
            confidence_pct: row.confidence_pct,
            thesis: row.thesis,
            kill_criteria: row.kill_criteria,
            is_unverified: row.is_unverified,
            claimed_call_date: row.claimed_call_date,
          })
          .select("id")
          .single();
        if (error) throw new Error(error.message);
        return data.id as string;
      },
    },
  };
}

export async function reviewAction(fields: PredictionFields): Promise<ReviewResult> {
  return reviewPrediction(fields, await deps());
}

export async function saveAction(fields: PredictionFields) {
  if (DEMO) return { ok: false as const, error: "Demo mode: saving is switched off." };
  const r = await createPrediction(fields, await deps());
  if (!r.ok) return r;
  updateTag(RECORD_TAG);
  redirect(`/predictions/${r.id}?saved=1`);
}
