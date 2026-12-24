"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";

export type LoginState = { sent: boolean; message: string | null };

const SAME_REPLY = "If that address is allowed to sign in, a link is on its way. Check your inbox and open it in this same browser.";

/**
 * Sends a magic link, but only to OWNER_EMAIL. Any other address gets the same reply and no email,
 * so the form can't be used to spam people or to discover the owner's address.
 */
export async function sendMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { sent: false, message: "Enter a valid email address." };

  const allowed = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!allowed || email !== allowed) return { sent: true, message: SAME_REPLY };

  const h = await headers();
  const origin = process.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: true },
  });
  if (error) return { sent: false, message: `Couldn't send the link: ${error.message}` };
  return { sent: true, message: SAME_REPLY };
}

export async function signOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/admin");
}
