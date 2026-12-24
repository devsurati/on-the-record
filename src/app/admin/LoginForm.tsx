"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./auth-actions";

export function LoginForm({ failed }: { failed: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, { sent: false, message: null });

  return (
    <form action={action} className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5">
      <p className="text-ink-2">Only the site owner can add predictions. Sign in with a one-time email link.</p>
      {failed && !state.message && (
        <p role="alert" className="text-sm text-miss">
          That sign-in link didn&apos;t work (it may have expired or been used already). Request a new one and open it in this same browser.
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-medium">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="h-11 rounded-lg border border-line bg-ground px-3 text-ink"
        />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 self-start rounded-lg bg-ink px-5 font-semibold text-ground disabled:opacity-60"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      {state.message && (
        <p role="status" className={`text-sm ${state.sent ? "text-ink-2" : "text-miss"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
