"use client";

import { useRef, useState, useTransition } from "react";
import { EXCHANGES, THESIS_MAX, type PredictionFields } from "@/lib/prediction-input";
import type { ReviewResult } from "@/lib/create-prediction";
import { claim } from "@/lib/format";
import type { Prediction } from "@/lib/data";
import { reviewAction, saveAction } from "./actions";

type Errors = Partial<Record<keyof PredictionFields, string>>;

const EMPTY: PredictionFields = {
  ticker: "",
  exchange: "TSX",
  prediction_type: "direction",
  direction: "up",
  target_price: "",
  deadline: "",
  confidence_pct: "65",
  thesis: "",
  kill_criteria: "",
  is_unverified: false,
  claimed_call_date: "",
};

const input = "h-11 w-full rounded-lg border border-line bg-ground px-3 text-ink";

export function AdminForm({ demo = false }: { demo?: boolean }) {
  const [f, setF] = useState<PredictionFields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [review, setReview] = useState<Extract<ReviewResult, { ok: true }> | null>(null);
  const [pending, start] = useTransition();
  const confirmHeading = useRef<HTMLHeadingElement>(null);

  const set = <K extends keyof PredictionFields>(k: K, v: PredictionFields[K]) => setF((x) => ({ ...x, [k]: v }));

  function onReview(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    start(async () => {
      const r = await reviewAction(f);
      if (r.ok) {
        setErrors({});
        setReview(r);
        requestAnimationFrame(() => confirmHeading.current?.focus());
      } else {
        setErrors(r.fieldErrors ?? {});
        setFormError(r.error ?? "Fix the highlighted fields.");
      }
    });
  }

  function onSave() {
    setFormError(null);
    start(async () => {
      const r = await saveAction(f); // redirects to the new call's page on success
      if (r && !r.ok) {
        setFormError(r.error ?? "Couldn't save.");
        if (r.fieldErrors) {
          setErrors(r.fieldErrors);
          setReview(null);
        }
      }
    });
  }

  if (review) {
    const v = review.value;
    const cur = v.exchange.startsWith("TSX") ? "C$" : "US$";
    const preview = { ...v, price_at_call: review.price, outcome: null } as unknown as Prediction;
    const rows: [string, string][] = [
      ["Ticker", `${v.ticker} · ${v.exchange}`],
      ["Claim", claim(preview)],
      ["Confidence", `${v.confidence_pct}%`],
      ["Benchmark", v.benchmark],
      ["Thesis", v.thesis],
      ["Kill criteria", v.kill_criteria],
      ...(v.is_unverified ? ([["Pre-launch call made on", v.claimed_call_date!]] as [string, string][]) : []),
      [v.is_unverified ? "Price at call" : "Price now (preview)", `${cur}${review.price.toFixed(2)} — ${review.priceNote}`],
    ];
    return (
      <section aria-labelledby="confirm" className="flex flex-col gap-5">
        <div role="alert" className="rounded-xl border-2 border-miss bg-miss/10 p-5">
          <h2 id="confirm" ref={confirmHeading} tabIndex={-1} className="text-xl font-bold text-ink outline-none">
            This cannot be edited or deleted.
          </h2>
          <p className="mt-2 text-ink-2 text-sm leading-relaxed">
            Once saved, this call is timestamped by the database and locked forever: no edits, no deletion, win or lose.
            {!v.is_unverified && " The price is fetched again at the moment you save; that is the price that counts."}
          </p>
        </div>
        <dl className="rounded-xl border border-line divide-y divide-line-soft">
          {rows.map(([k, val]) => (
            <div key={k} className="grid sm:grid-cols-[180px_1fr] gap-1 sm:gap-4 px-4 py-3">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-sm whitespace-pre-wrap break-words">{val}</dd>
            </div>
          ))}
        </dl>
        {formError && <p role="alert" className="text-sm text-miss">{formError}</p>}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onSave}
            disabled={pending || demo}
            className="min-h-11 rounded-lg bg-miss px-5 font-semibold text-ground disabled:opacity-60"
          >
            {pending ? "Saving…" : demo ? "Saving is off in demo mode" : "Save permanently"}
          </button>
          <button
            type="button"
            onClick={() => setReview(null)}
            disabled={pending}
            className="min-h-11 rounded-lg border border-line px-5 hover:border-ink-2"
          >
            Back to edit
          </button>
        </div>
      </section>
    );
  }

  const err = (k: keyof PredictionFields) =>
    errors[k] ? (
      <p id={`${k}-err`} className="text-sm text-miss">
        {errors[k]}
      </p>
    ) : null;
  const a11y = (k: keyof PredictionFields) => ({
    "aria-invalid": errors[k] ? true : undefined,
    "aria-describedby": errors[k] ? `${k}-err` : undefined,
  });
  const thesisLen = [...f.thesis].length;

  return (
    <form onSubmit={onReview} noValidate className="flex flex-col gap-5 rounded-xl border border-line bg-panel p-5">
      {demo && <p className="text-sm text-miss">Demo mode: you can try the form; nothing can be saved.</p>}
      <p className="text-sm text-muted">
        There is no price field: the server fetches the price when you save. All times are Toronto time.
      </p>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ticker" className="text-sm font-medium">Ticker</label>
          <input id="ticker" value={f.ticker} onChange={(e) => set("ticker", e.target.value.toUpperCase())} className={`${input} num uppercase`} autoComplete="off" {...a11y("ticker")} />
          {err("ticker")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="exchange" className="text-sm font-medium">Exchange</label>
          <select id="exchange" value={f.exchange} onChange={(e) => set("exchange", e.target.value)} className={input} {...a11y("exchange")}>
            {EXCHANGES.map((x) => (
              <option key={x} value={x}>
                {x} {x.startsWith("TSX") ? "(CAD, vs XIC.TO)" : "(USD, vs SPY)"}
              </option>
            ))}
          </select>
          {err("exchange")}
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium mb-1.5">Prediction type</legend>
        {[
          ["direction", "Direction", "Closes above / below today's price on the deadline"],
          ["target_price", "Target price", "Touches a price (daily high / low) by the deadline"],
          ["vs_benchmark", "Versus benchmark", "Beats / trails XIC.TO or SPY over the window"],
        ].map(([val, label, hint]) => (
          <label key={val} className="flex items-start gap-3 min-h-11 rounded-lg border border-line px-3 py-2.5 has-[:checked]:border-win">
            <input type="radio" name="type" value={val} checked={f.prediction_type === val} onChange={() => set("prediction_type", val)} className="mt-1 accent-[#7db8ff]" />
            <span>
              <span className="font-medium">{label}</span>
              <span className="block text-xs text-muted">{hint}</span>
            </span>
          </label>
        ))}
        {err("prediction_type")}
      </fieldset>

      <div className="grid sm:grid-cols-2 gap-4">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium mb-1.5">Direction</legend>
          <div className="flex gap-2">
            {(["up", "down"] as const).map((d) => (
              <label key={d} className="flex-1 flex items-center justify-center gap-2 min-h-11 rounded-lg border border-line has-[:checked]:border-win has-[:checked]:bg-win/10">
                <input type="radio" name="direction" value={d} checked={f.direction === d} onChange={() => set("direction", d)} className="accent-[#7db8ff]" />
                {f.prediction_type === "vs_benchmark" ? (d === "up" ? "Beats" : "Trails") : d === "up" ? "Up" : "Down"}
              </label>
            ))}
          </div>
          {err("direction")}
        </fieldset>
        {f.prediction_type === "target_price" && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="target" className="text-sm font-medium">Target price ({f.exchange.startsWith("TSX") ? "CAD" : "USD"})</label>
            <input id="target" inputMode="decimal" value={f.target_price} onChange={(e) => set("target_price", e.target.value)} className={`${input} num`} {...a11y("target_price")} />
            {err("target_price")}
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="deadline" className="text-sm font-medium">Deadline</label>
          <input id="deadline" type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} className={`${input} num`} {...a11y("deadline")} />
          {err("deadline")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="confidence" className="text-sm font-medium">
            Confidence: <span className="num">{f.confidence_pct}%</span>
          </label>
          <input id="confidence" type="range" min={50} max={99} step={1} value={f.confidence_pct} onChange={(e) => set("confidence_pct", e.target.value)} className="h-11 accent-[#7db8ff]" {...a11y("confidence_pct")} />
          {err("confidence_pct")}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between">
          <label htmlFor="thesis" className="text-sm font-medium">Thesis</label>
          <span className={`num text-xs ${thesisLen > THESIS_MAX ? "text-miss" : "text-muted"}`} aria-live="polite">
            {thesisLen}/{THESIS_MAX}
          </span>
        </div>
        <textarea id="thesis" rows={3} value={f.thesis} onChange={(e) => set("thesis", e.target.value)} className="w-full rounded-lg border border-line bg-ground px-3 py-2 text-ink" {...a11y("thesis")} />
        {err("thesis")}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="kill" className="text-sm font-medium">Kill criteria <span className="text-muted font-normal">(what would prove you wrong)</span></label>
        <textarea id="kill" rows={2} value={f.kill_criteria} onChange={(e) => set("kill_criteria", e.target.value)} className="w-full rounded-lg border border-line bg-ground px-3 py-2 text-ink" {...a11y("kill_criteria")} />
        {err("kill_criteria")}
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-line-soft p-3">
        <label className="flex items-center gap-3 min-h-11">
          <input type="checkbox" checked={f.is_unverified} onChange={(e) => set("is_unverified", e.target.checked)} className="h-5 w-5 accent-[#fdba74]" />
          <span>
            Pre-launch call <span className="text-muted text-sm">(goes to the unverified archive, never counted)</span>
          </span>
        </label>
        {f.is_unverified && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="claimed" className="text-sm font-medium">Date the call was originally made</label>
            <input id="claimed" type="date" value={f.claimed_call_date} onChange={(e) => set("claimed_call_date", e.target.value)} className={`${input} num sm:w-60`} {...a11y("claimed_call_date")} />
            <p className="text-xs text-muted">Its price will be that day&apos;s official close, fetched by the server.</p>
            {err("claimed_call_date")}
          </div>
        )}
      </div>

      {formError && <p role="alert" className="text-sm text-miss">{formError}</p>}
      <button type="submit" disabled={pending} className="min-h-11 self-start rounded-lg bg-ink px-5 font-semibold text-ground disabled:opacity-60">
        {pending ? "Checking…" : "Review before saving"}
      </button>
    </form>
  );
}
