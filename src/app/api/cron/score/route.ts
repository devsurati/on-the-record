import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { hasCronSecret } from "@/lib/cron-auth";
import { RECORD_TAG } from "@/lib/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { runScoringJob } from "@/lib/scoring-job";
import { supabaseScoringStore, twelveDataPrices } from "@/lib/scoring-store";

export const maxDuration = 300;

/**
 * Daily scoring job. Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET".
 * Schedule (vercel.json) is in UTC: 22:30 UTC = 5:30 pm Toronto in winter, 6:30 pm in summer,
 * so it always runs after the 4 pm close.
 */
export async function GET(req: Request) {
  if (!hasCronSecret(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const run = await runScoringJob({
    store: supabaseScoringStore(createAdminClient()),
    prices: twelveDataPrices,
    // Vercel Cron identifies itself; anything else holding the secret is a manual run and is logged as one.
    trigger: req.headers.get("user-agent")?.startsWith("vercel-cron") ? "cron" : "manual",
  });

  // Public pages cache the record for a few minutes; refresh them now that outcomes / the run log changed.
  revalidateTag(RECORD_TAG, "max");

  // Always 200 so a partial run isn't retried in a loop; failures are in the public scoring_runs log.
  return NextResponse.json(run);
}
