import type { Metadata } from "next";
import { Suspense } from "react";
import { getRecord } from "@/lib/data";
import { PredictionCard } from "@/components/PredictionCard";

export const metadata: Metadata = { title: "Unverified archive" };

export default function UnverifiedPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Unverified archive</h1>
        <div className="rounded-lg border border-miss/60 bg-miss/10 px-4 py-3 text-sm leading-relaxed max-w-3xl">
          <strong>Not counted anywhere.</strong> These calls were made before this site launched. Their dates and prices
          are Dev&apos;s own claims and can&apos;t be proven, so they are kept separate and excluded from the hit rate,
          returns, calibration and Brier score. They are scored by the same job, and locked the same way once saved.
        </div>
      </header>
      <Suspense fallback={<p className="text-muted">Loading…</p>}>
        <Archive />
      </Suspense>
    </div>
  );
}

async function Archive() {
  const calls = (await getRecord()).filter((p) => p.is_unverified);
  if (calls.length === 0) return <p className="rounded-xl border border-dashed border-line p-6 text-ink-2">No pre-launch calls have been added.</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {calls.map((p) => (
        <PredictionCard key={p.id} p={p} />
      ))}
    </div>
  );
}
