import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { io } from "next/cache";
import { getAudit, getPrediction, getPriceSeries, type AuditEntry, type Prediction } from "@/lib/data";
import { callDate, claim, currencyOf, dateTime, day, exactTime, money, pct } from "@/lib/format";
import { ResultBadge } from "@/components/PredictionCard";
import { PriceChart } from "@/components/PriceChart";

const TYPE_LABEL = { direction: "Direction", target_price: "Target price", vs_benchmark: "Versus benchmark" };

export default function PredictionPage({ params }: PageProps<"/predictions/[id]">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/predictions/[id]">["params"] }) {
  const { id } = await params;
  const p = await getPrediction(id);
  if (!p) notFound();
  const audit = await getAudit(p.id);

  const rows: [string, React.ReactNode][] = [
    [p.is_unverified ? "Saved on this site" : "Called (database time)", <span key="c" className="num">{exactTime(p.created_at)}</span>],
    ...(p.is_unverified ? [["Claimed call date", day(p.claimed_call_date!)] as [string, React.ReactNode]] : []),
    ["Type", TYPE_LABEL[p.prediction_type]],
    ["Price at call (server)", <span key="p" className="num">{money(p.price_at_call, p.exchange)}</span>],
    [`${p.benchmark} at call`, <span key="b" className="num">{p.benchmark_price_at_call.toFixed(2)}</span>],
    ...(p.target_price != null ? [["Target", <span key="t" className="num">{money(p.target_price, p.exchange)}</span>] as [string, React.ReactNode]] : []),
    ["Deadline", day(p.deadline)],
    ["Confidence", <span key="cf" className="num">{p.confidence_pct}%</span>],
    ["Kill criteria", p.kill_criteria],
  ];

  return (
    <div className="flex flex-col gap-8">
      <Link href={p.is_unverified ? "/unverified" : "/predictions"} className="text-sm">
        ← {p.is_unverified ? "Unverified archive" : "All predictions"}
      </Link>

      {p.is_unverified && (
        <p className="rounded-lg border border-miss/60 bg-miss/10 px-4 py-3 text-sm text-ink">
          <strong>Unverified pre-launch call.</strong> Made before this site existed, so its date can&apos;t be proven.
          It is not counted in any statistic.
        </p>
      )}

      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="num text-3xl font-bold">
            {p.ticker} <span className="text-muted text-lg font-normal">{p.exchange} · {currencyOf(p.exchange)}</span>
          </h1>
          <ResultBadge p={p} />
        </div>
        <p className="text-xl font-medium">{claim(p)}</p>
        <blockquote className="text-ink-2 leading-relaxed border-l-0">“{p.thesis}”</blockquote>
      </header>

      {p.outcome && <OutcomePanel p={p} />}

      <section aria-labelledby="chart" className="rounded-xl border border-line bg-panel p-5 flex flex-col gap-3">
        <h2 id="chart" className="text-lg font-semibold">Price since the call</h2>
        <Suspense fallback={<p className="text-sm text-muted">Loading prices…</p>}>
          <Chart p={p} />
        </Suspense>
      </section>

      <section aria-labelledby="record" className="flex flex-col gap-3">
        <h2 id="record" className="text-lg font-semibold">The locked record</h2>
        <dl className="rounded-xl border border-line divide-y divide-line-soft">
          {rows.map(([k, v]) => (
            <div key={k} className="grid sm:grid-cols-[220px_1fr] gap-1 sm:gap-4 px-4 py-3">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-sm">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted">
          These fields are locked by a database trigger and can never be changed or deleted. ID <span className="num">{p.id}</span>
        </p>
      </section>

      <section aria-labelledby="audit" className="flex flex-col gap-3">
        <h2 id="audit" className="text-lg font-semibold">Audit log</h2>
        <p className="text-sm text-muted">
          Every write to this call, recorded by the database itself. Append-only and public.
        </p>
        <ol className="flex flex-col gap-2">
          {audit.map((a) => (
            <AuditRow key={a.id} a={a} />
          ))}
        </ol>
      </section>
    </div>
  );
}

function OutcomePanel({ p }: { p: Prediction }) {
  const o = p.outcome!;
  return (
    <section aria-labelledby="outcome" className={`rounded-xl border p-5 ${o.correct ? "border-win/60" : "border-miss/60"}`}>
      <h2 id="outcome" className="text-lg font-semibold">
        Scored {o.correct ? "correct" : "wrong"}
      </h2>
      <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
        <div>
          <dt className="text-muted text-xs">Close used ({day(o.close_date)})</dt>
          <dd className="num mt-1">{money(o.close_on_deadline, p.exchange)}</dd>
        </div>
        <div>
          <dt className="text-muted text-xs">Stock return</dt>
          <dd className="num mt-1">{pct(o.stock_return_pct)}</dd>
        </div>
        <div>
          <dt className="text-muted text-xs">{p.benchmark} return</dt>
          <dd className="num mt-1">{pct(o.benchmark_return_pct)}</dd>
        </div>
        <div>
          <dt className="text-muted text-xs">Excess return</dt>
          <dd className="num mt-1">{pct(o.excess_return_pct)}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted mt-3">Resolved {dateTime(o.resolved_at)} by the scoring job.</p>
    </section>
  );
}

async function Chart({ p }: { p: Prediction }) {
  const start = callDate(p);
  await io(); // "today" must be read at request time
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  const end = p.deadline < today ? p.deadline : today;
  const bars = await getPriceSeries(p.ticker, p.exchange, start, end);
  if (!bars) return <p className="text-sm text-muted">Price chart unavailable right now (data source didn&apos;t respond).</p>;
  return (
    <PriceChart
      bars={bars}
      callDate={start}
      deadline={p.deadline}
      target={p.target_price}
      callPrice={p.price_at_call}
      currency={currencyOf(p.exchange)}
    />
  );
}

function AuditRow({ a }: { a: AuditEntry }) {
  const changed =
    a.operation === "UPDATE" && a.old_values && a.new_values
      ? Object.keys(a.new_values).filter((k) => JSON.stringify(a.old_values![k]) !== JSON.stringify(a.new_values![k]))
      : [];
  return (
    <li className="rounded-lg border border-line bg-panel px-4 py-3 text-sm">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="num text-ink">#{a.id}</span>
        <span className="num text-ink-2">{exactTime(a.at)}</span>
        <span className="font-medium">
          {a.operation} {a.table_name}
        </span>
        <span className="text-muted">by {a.db_role}</span>
      </div>
      {changed.length > 0 && (
        <p className="mt-1 text-ink-2">
          Changed:{" "}
          {changed.map((k) => (
            <span key={k} className="num">
              {k} {String(a.old_values![k])} → {String(a.new_values![k])}{" "}
            </span>
          ))}
        </p>
      )}
      <details className="mt-2">
        <summary className="cursor-pointer text-muted text-xs min-h-6">Raw values</summary>
        <pre className="num mt-2 overflow-x-auto text-xs text-ink-2 whitespace-pre-wrap break-all">
          {JSON.stringify({ old: a.old_values, new: a.new_values }, null, 2)}
        </pre>
      </details>
    </li>
  );
}
