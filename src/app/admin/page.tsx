import type { Metadata } from "next";
import { Suspense } from "react";
import { getViewer } from "@/lib/supabase/server";
import { DEMO } from "@/lib/demo";
import { signOut } from "./auth-actions";
import { LoginForm } from "./LoginForm";
import { AdminForm } from "./AdminForm";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Add a prediction</h1>
      <Suspense fallback={<p className="text-muted">Checking sign-in…</p>}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Gate({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  const sp = await searchParams;
  if (DEMO) return <AdminForm demo />;

  const viewer = await getViewer();

  if (viewer.kind === "anonymous") {
    return <LoginForm failed={sp.login === "failed"} />;
  }

  const signOutButton = (
    <form action={signOut}>
      <button type="submit" className="min-h-11 rounded-lg border border-line px-4 text-sm hover:border-ink-2">
        Sign out
      </button>
    </form>
  );

  if (viewer.kind === "not-owner") {
    return (
      <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5">
        <p>
          Signed in as <strong>{viewer.email}</strong>, but this account can&apos;t add predictions.
        </p>
        {!viewer.ownerConfigured && (
          <div className="text-sm text-ink-2 flex flex-col gap-2">
            <p>
              <strong className="text-ink">First-time setup:</strong> no owner is configured yet. If this is your account,
              set <code className="num">OWNER_USER_ID</code> in Vercel to the id below and redeploy:
            </p>
            <p className="num text-ink break-all rounded bg-ground px-3 py-2 border border-line">{viewer.userId}</p>
          </div>
        )}
        {signOutButton}
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>Signed in as {viewer.email}</span>
        {signOutButton}
      </div>
      <AdminForm />
    </>
  );
}
