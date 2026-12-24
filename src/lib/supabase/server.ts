import { io } from "next/cache";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

/** Per-request Supabase client bound to the visitor's auth cookies (anon key; RLS applies). */
export async function createServerSupabase() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. src/proxy.ts refreshes the session.
        }
      },
    },
  });
}

export type Viewer =
  | { kind: "anonymous" }
  | { kind: "not-owner"; userId: string; email: string | null; ownerConfigured: boolean }
  | { kind: "owner"; userId: string; email: string | null };

/**
 * Who is asking. Uses getUser(), which verifies the session with Supabase Auth, so a forged cookie fails.
 * Only the account whose id equals OWNER_USER_ID is the owner.
 */
export async function getViewer(): Promise<Viewer> {
  await io(); // Supabase reads the clock to check the session, which must happen at request time.
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { kind: "anonymous" };
  const owner = process.env.OWNER_USER_ID?.trim();
  if (owner && data.user.id === owner) return { kind: "owner", userId: data.user.id, email: data.user.email ?? null };
  return { kind: "not-owner", userId: data.user.id, email: data.user.email ?? null, ownerConfigured: Boolean(owner) };
}
