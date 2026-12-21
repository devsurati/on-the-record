import Link from "next/link";
import type { Prediction } from "@/lib/data";
import { claim, dateTime, day, money, pct, resultOf } from "@/lib/format";

const BADGE = {
  correct: { label: "Correct", cls: "bg-win text-ground" },
  wrong: { label: "Wrong", cls: "bg-miss text-ground" },
  open: { label: "Open", cls: "border border-line text-ink-2" },
} as const;

export function ResultBadge({ p }: { p: Prediction }) {
  const b = BADGE[resultOf(p)];
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${b.cls}`}>{b.label}</span>;
}

export function PredictionCard({ p }: { p: Prediction }) {
  return (
    <article className="rounded-xl border border-line bg-panel p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="num font-semibold text-[17px]">
          <Link href={`/predictions/${p.id}`} className="text-ink hover:text-win">
            {p.ticker} <span className="text-muted font-normal text-sm">{p.exchange}</span>
          </Link>
        </h3>
        <ResultBadge p={p} />
      </div>
      <p className="font-medium">{claim(p)}</p>
      <p className="text-sm text-ink-2 leading-relaxed">{p.thesis}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs text-muted border-t border-line-soft pt-3">
        <div>
          <dt>{p.is_unverified ? "Claimed made" : "Called"}</dt>
          <dd className="num text-ink mt-1">{p.is_unverified ? day(p.claimed_call_date!) : dateTime(p.created_at)}</dd>
        </div>
        <div>
          <dt>Price at call</dt>
          <dd className="num text-ink mt-1">{money(p.price_at_call, p.exchange)}</dd>
        </div>
        <div>
          <dt>Confidence</dt>
          <dd className="num text-ink mt-1">{p.confidence_pct}%</dd>
        </div>
        <div>
          <dt>{p.outcome ? "Result" : "Deadline"}</dt>
          <dd className="num text-ink mt-1">
            {p.outcome ? `${pct(p.outcome.stock_return_pct)} vs ${pct(p.outcome.benchmark_return_pct)}` : day(p.deadline)}
          </dd>
        </div>
      </dl>
    </article>
  );
}
