import type { DailyBar } from "@/lib/scoring";
import { day } from "@/lib/format";

/**
 * Daily closes from the call to the deadline (or today). Server-rendered SVG, no client JS.
 * Dashed line = price at call (split-adjusted series, so it is drawn at the series' value on the call day).
 */
export function PriceChart({
  bars,
  callDate,
  deadline,
  target,
  callPrice,
  currency,
}: {
  bars: DailyBar[];
  callDate: string;
  deadline: string;
  target: number | null;
  callPrice: number;
  currency: string;
}) {
  const W = 720;
  const H = 260;
  const P = { l: 56, r: 16, t: 16, b: 28 };
  const callBar = [...bars].reverse().find((b) => b.date <= callDate);
  const series = bars.filter((b) => b.date >= (callBar?.date ?? callDate));
  if (series.length < 2) return <p className="text-sm text-muted">Not enough trading days yet to draw a chart.</p>;

  // Draw the call level and target on the series' own (split-adjusted) scale.
  const scale = callBar ? callBar.close / callPrice : 1;
  const ref = callPrice * scale;
  const tgt = target == null ? null : target * scale;
  const vals = [...series.map((b) => b.close), ref, ...(tgt ? [tgt] : [])];
  const lo = Math.min(...vals) * 0.98;
  const hi = Math.max(...vals) * 1.02;
  const t0 = Date.parse(series[0].date);
  const t1 = Math.max(Date.parse(deadline), Date.parse(series.at(-1)!.date));
  const x = (d: string) => P.l + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const path = series.map((b, i) => `${i ? "L" : "M"}${x(b.date).toFixed(1)},${y(b.close).toFixed(1)}`).join(" ");
  const last = series.at(-1)!;
  const ticks = [lo, (lo + hi) / 2, hi];
  const up = last.close >= ref;

  return (
    <figure className="flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto"
        role="img"
        aria-label={`Daily closes from ${day(series[0].date)} to ${day(last.date)}: ${series[0].close} to ${last.close} ${currency}${tgt ? `; target ${target}` : ""}.`}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="#1c2229" />
            <text x={P.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#9aa3ae" fontFamily="var(--font-jetbrains)">
              {v.toFixed(2)}
            </text>
          </g>
        ))}
        <line x1={P.l} x2={W - P.r} y1={y(ref)} y2={y(ref)} stroke="#9aa3ae" strokeDasharray="5 4" />
        <text x={W - P.r} y={y(ref) - 6} textAnchor="end" fontSize="11" fill="#b8c0ca">at call</text>
        {tgt != null && (
          <>
            <line x1={P.l} x2={W - P.r} y1={y(tgt)} y2={y(tgt)} stroke="#fdba74" strokeDasharray="2 4" />
            <text x={W - P.r} y={y(tgt) - 6} textAnchor="end" fontSize="11" fill="#fdba74">target</text>
          </>
        )}
        <line x1={x(deadline)} x2={x(deadline)} y1={P.t} y2={H - P.b} stroke="#2b333d" />
        <text x={x(deadline)} y={H - 8} textAnchor="end" fontSize="11" fill="#9aa3ae">deadline</text>
        <text x={P.l} y={H - 8} fontSize="11" fill="#9aa3ae">{day(series[0].date)}</text>
        <path d={path} fill="none" stroke={up ? "#7db8ff" : "#fdba74"} strokeWidth="2" strokeLinejoin="round" />
        <circle cx={x(last.date)} cy={y(last.close)} r="3.5" fill={up ? "#7db8ff" : "#fdba74"} />
      </svg>
      <figcaption className="text-xs text-muted">
        Daily closes in {currency}, adjusted for splits. Source: Twelve Data.
      </figcaption>
    </figure>
  );
}
