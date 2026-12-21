import type { CalibrationBucket } from "@/lib/scoring";

/** Stated confidence (dashed outline) vs actual hit rate (solid bar), per confidence bucket. Plain HTML, no JS. */
export function CalibrationChart({ buckets }: { buckets: CalibrationBucket[] }) {
  const summary = buckets
    .map((b) => `${b.label}%: ${b.count} calls${b.count ? `, said ${b.avgConfidence}%, hit ${b.hitRate}%` : ""}`)
    .join("; ");
  return (
    <figure className="flex flex-col gap-4" aria-label={`Calibration. ${summary}`}>
      <div className="flex flex-wrap gap-5 text-[13px] text-ink-2" aria-hidden="true">
        <span className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-sm border-[1.5px] border-dashed border-muted" /> Stated confidence
        </span>
        <span className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-sm bg-win" /> Actual hit rate
        </span>
      </div>
      <div className="relative grid grid-cols-5 gap-3 sm:gap-6 h-56 border-b border-line" aria-hidden="true">
        {[25, 50, 75].map((y) => (
          <div key={y} className="absolute inset-x-0 border-t border-line-soft" style={{ bottom: `${y}%` }}>
            <span className="absolute -top-2.5 -left-0 text-[10px] text-muted num bg-panel pr-1">{y}%</span>
          </div>
        ))}
        {buckets.map((b) => (
          <div key={b.label} className="relative h-full flex items-end justify-center">
            {b.count > 0 && (
              <>
                <div
                  className="absolute bottom-0 left-[15%] right-[15%] border-[1.5px] border-b-0 border-dashed border-muted rounded-t"
                  style={{ height: `${b.avgConfidence}%` }}
                />
                <div className="relative w-[44%] bg-win rounded-t" style={{ height: `${Math.max(b.hitRate ?? 0, 1)}%` }} />
              </>
            )}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-3 sm:gap-6 text-center text-xs">
        {buckets.map((b) => (
          <div key={b.label}>
            <div className="num text-ink">{b.label}%</div>
            <div className="text-muted mt-0.5">
              {b.count === 0 ? "no calls" : `${b.count} · hit ${b.hitRate}%`}
            </div>
          </div>
        ))}
      </div>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
