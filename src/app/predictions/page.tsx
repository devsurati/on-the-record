import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getRecord } from "@/lib/data";
import { resultOf } from "@/lib/format";
import { PredictionCard } from "@/components/PredictionCard";

export const metadata: Metadata = { title: "Predictions" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "resolved", label: "Resolved" },
  { key: "correct", label: "Correct" },
  { key: "wrong", label: "Wrong" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

export default function PredictionsPage({ searchParams }: PageProps<"/predictions">) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Predictions</h1>
        <p className="text-ink-2">Every call made on this site, newest first. Wrong calls stay up forever.</p>
      </header>
      <Suspense fallback={<p className="text-muted">Loading…</p>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: { searchParams: PageProps<"/predictions">["searchParams"] }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const status = (FILTERS.some((f) => f.key === one(sp.status)) ? one(sp.status) : "all") as FilterKey;
  const ticker = one(sp.ticker).toUpperCase().replace(/[^A-Z0-9.\-]/g, "").slice(0, 12);

  const all = (await getRecord()).filter((p) => !p.is_unverified);
  const tickers = [...new Set(all.map((p) => p.ticker))].sort();
  const shown = all.filter((p) => {
    const r = resultOf(p);
    const okStatus =
      status === "all" || (status === "resolved" ? r !== "open" : r === status);
    return okStatus && (!ticker || p.ticker === ticker);
  });
  const count = (k: FilterKey) =>
    all.filter((p) => (!ticker || p.ticker === ticker) && (k === "all" || (k === "resolved" ? resultOf(p) !== "open" : resultOf(p) === k))).length;

  const href = (s: FilterKey, t: string) => {
    const q = new URLSearchParams();
    if (s !== "all") q.set("status", s);
    if (t) q.set("ticker", t);
    const qs = q.toString();
    return qs ? `/predictions?${qs}` : "/predictions";
  };

  return (
    <>
      <nav aria-label="Filters" className="flex flex-col gap-3">
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const on = f.key === status;
            return (
              <li key={f.key}>
                <Link
                  href={href(f.key, ticker)}
                  aria-current={on ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm border ${
                    on ? "bg-ink text-ground border-ink hover:text-ground" : "border-line text-ink-2 hover:text-ink"
                  }`}
                >
                  {f.label} <span className="num text-xs opacity-70">{count(f.key)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <form action="/predictions" className="flex flex-wrap items-center gap-2">
          {status !== "all" && <input type="hidden" name="status" value={status} />}
          <label htmlFor="ticker" className="text-sm text-muted">Ticker</label>
          <input
            id="ticker"
            name="ticker"
            list="tickers"
            defaultValue={ticker}
            placeholder="SHOP"
            className="num h-11 w-36 rounded-lg border border-line bg-panel px-3 uppercase text-ink placeholder:text-muted"
          />
          <datalist id="tickers">
            {tickers.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <button type="submit" className="h-11 rounded-lg border border-line px-4 text-sm hover:border-ink-2">
            Filter
          </button>
          {ticker && (
            <Link href={href(status, "")} className="text-sm">
              Clear ticker
            </Link>
          )}
        </form>
      </nav>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-ink-2">
          {all.length === 0 ? "No calls yet." : "No calls match these filters."}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {shown.map((p) => (
            <PredictionCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </>
  );
}
