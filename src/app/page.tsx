import Link from "next/link";
import { Suspense } from "react";
import { getLastRun, getRecord, scorecardFor } from "@/lib/data";
import { pct, dateTime } from "@/lib/format";
import { CalibrationChart } from "@/components/CalibrationChart";
import { PredictionCard } from "@/components/PredictionCard";

export default function Home() {
  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl sm:text-[44px] font-bold tracking-tight leading-tight">Every call, every miss, timestamped.</h1>
        <p className="text-ink-2 text-[17px] max-w-2xl leading-relaxed">
          Each prediction is locked the moment it&apos;s saved: the database sets the time, the server fetches the
          price, and nothing can be edited or deleted. A daily job scores calls from official closing prices.
        </p>
      </header>
      <Suspense fallback={<p className="text-muted">Loading the record…</p>}>
        <Scorecard />
      </Suspense>
    </div>
  );
}

async function Scorecard() {
  const [record, lastRun] = await Promise.all([getRecord(), getLastRun()]);
  const s = scorecardFor(record);
  const open = record.filter((p) => !p.is_unverified && !p.outcome).length;
  const latest = record.filter((p) => !p.is_unverified).slice(0, 3);

  return (
    <>
      <section aria-labelledby="stats" className="flex flex-col gap-3">
        <h2 id="stats" className="sr-only">Scorecard</h2>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Stat label="Resolved calls" value={String(s.total)} sub={`+ ${open} open`} />
          <Stat
            label="Hit rate"
            value={s.hitRate == null ? "—" : `${s.hitRate}%`}
            sub={s.total ? `${s.correct} right · ${s.total - s.correct} wrong` : "no resolved calls yet"}
            accent
          />
          <Stat label="Avg stock return" value={pct(s.avgStockReturn)} sub={`vs benchmark ${pct(s.avgBenchmarkReturn)}`} />
          <Stat
            label="Avg excess return"
            value={pct(s.avgExcessReturn)}
            sub={`acted on: ${pct(s.avgCallExcessReturn)}`}
            help="Stock return minus benchmark return. “Acted on” counts down calls as shorts."
          />
          <Stat
            label="Brier score"
            value={s.brier == null ? "—" : s.brier.toFixed(3)}
            sub="lower is better · 0.25 = coin flip"
          />
        </div>
        <p className="text-xs text-muted">
          Counts only calls made on this site and already resolved. Pre-launch calls are in the{" "}
          <Link href="/unverified">unverified archive</Link> and never counted.
          {lastRun && <> Last scoring run: {dateTime(lastRun.started_at)} ({lastRun.status}).</>}
        </p>
      </section>

      <section aria-labelledby="calibration" className="rounded-xl border border-line bg-panel p-5 sm:p-6 flex flex-col gap-4">
        <div>
          <h2 id="calibration" className="text-xl font-semibold">Calibration</h2>
          <p className="text-sm text-muted mt-1">
            When I say 70%, am I right about 70% of the time? Each bucket compares stated confidence with the actual hit rate.
          </p>
        </div>
        <CalibrationChart buckets={s.calibration} />
      </section>

      <section aria-labelledby="latest" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="latest" className="text-xl font-semibold">Latest calls</h2>
          <Link href="/predictions" className="text-sm">All predictions →</Link>
        </div>
        {latest.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-6 text-ink-2">
            No calls yet. The first one will appear here, with its timestamp and price, the moment it&apos;s made.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {latest.map((p) => (
              <PredictionCard key={p.id} p={p} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function Stat({ label, value, sub, accent, help }: { label: string; value: string; sub: string; accent?: boolean; help?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4 sm:p-5" title={help}>
      <div className="text-[13px] text-muted">{label}</div>
      <div className={`num text-[28px] sm:text-[32px] font-semibold mt-1 leading-tight ${accent ? "text-win" : ""}`}>{value}</div>
      <div className="text-xs text-muted mt-1">{sub}</div>
    </div>
  );
}
