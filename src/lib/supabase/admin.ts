import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client. SERVER ONLY: used by the scoring cron and the /admin server action.
 * The key bypasses RLS (but not the lock / no-delete triggers) and must never reach the browser.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  if (typeof window !== "undefined") throw new Error("createAdminClient must not run in the browser");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
