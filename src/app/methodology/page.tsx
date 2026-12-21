import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Methodology" };

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-xl font-semibold">{title}</h2>
      <div className="flex flex-col gap-3 text-ink-2 leading-relaxed">{children}</div>
    </section>
  );
}

export default function MethodologyPage() {
  return (
    <article className="flex flex-col gap-10 max-w-3xl">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Methodology</h1>
        <p className="text-ink-2 text-[17px] leading-relaxed">
          This site exists to make my record impossible to fudge, including by me. Here is exactly how.
        </p>
      </header>

      <Section id="locking" title="How a call is locked">
        <ul className="list-disc pl-5 flex flex-col gap-2">
          <li>
            <strong className="text-ink">The time is the database&apos;s.</strong> When a call is saved, Postgres stamps it
            with its own clock. Any time sent by a browser is thrown away.
          </li>
          <li>
            <strong className="text-ink">The price is the server&apos;s.</strong> The admin form has no price box. The server
            fetches the live price from Twelve Data at the moment of saving, together with the benchmark&apos;s price.
            Nobody, me included, can add a call straight to the database.
          </li>
          <li>
            <strong className="text-ink">Nothing can change afterwards.</strong> A database trigger rejects any edit to the
            ticker, prices, call type, direction, target, deadline, confidence, thesis, kill criteria or timestamp, whoever
            asks. The only field that ever changes is the status, from open to resolved, when the call is scored.
          </li>
        </ul>
      </Section>

      <Section id="no-delete" title="The no-delete rule">
        <p>
          Predictions, outcomes, the audit log and the scoring log cannot be deleted or emptied: triggers reject it for
          every account, including the site&apos;s own server key. Wrong calls stay up forever.
        </p>
        <p>
          Every insert and update is written to a public, append-only audit log with the old and new values and a
          timestamp. Each call&apos;s page shows its entries. Audit entries are numbered in order, so a removed entry
          would leave a visible gap.
        </p>
        <p>
          <strong className="text-ink">What this can&apos;t stop:</strong> whoever runs the database project could, as its
          administrator, remove the triggers. The rules are public in the{" "}
          <span className="num">supabase/migrations</span> folder of the source code, and the audit trail makes tampering
          visible rather than impossible.
        </p>
      </Section>

      <Section id="scoring" title="How calls are scored">
        <p>
          A job runs every day after the market closes (5:30 pm Toronto in winter, 6:30 pm in summer). It finds every open
          call whose deadline has passed and scores it with the official close on the deadline, or the last trading day
          before it if the deadline isn&apos;t a trading day.
        </p>
        <dl className="flex flex-col gap-3">
          <div>
            <dt className="text-ink font-medium">Direction</dt>
            <dd>Correct if that close is above (up) or below (down) the price at call. Unchanged counts as wrong.</dd>
          </div>
          <div>
            <dt className="text-ink font-medium">Target price</dt>
            <dd>
              Correct if the stock&apos;s daily high (up) or low (down) touched the target on any full trading day after the
              call day, up to the deadline. The call day itself doesn&apos;t count, since its high or low may have happened
              before the call.
            </dd>
          </div>
          <div>
            <dt className="text-ink font-medium">Versus benchmark</dt>
            <dd>
              Correct if the stock&apos;s return beat (up) or trailed (down) the benchmark&apos;s over the same window. The
              benchmark is XIC (iShares Core S&amp;P/TSX Capped Composite) for TSX stocks and SPY for US stocks.
            </dd>
          </div>
        </dl>
        <p>
          Returns are price returns (dividends not included), measured from the price at call to the close used. Stock
          splits are adjusted for, so a split during a call can&apos;t change its result. If any price is missing or the
          data source fails, the call stays open, the failure is logged, and the job tries again the next day. It never
          estimates a price.
        </p>
      </Section>

      <Section id="stats" title="The scorecard">
        <ul className="list-disc pl-5 flex flex-col gap-2">
          <li><strong className="text-ink">Hit rate:</strong> correct calls ÷ resolved calls.</li>
          <li>
            <strong className="text-ink">Average excess return:</strong> stock return minus benchmark return, averaged.
            &ldquo;Acted on&rdquo; treats each down call as a short, so a falling stock counts in my favour when I said it
            would fall.
          </li>
          <li>
            <strong className="text-ink">Brier score:</strong> the average of (confidence − outcome)², where outcome is 1
            for correct and 0 for wrong. 0 is perfect; always saying 50% scores 0.25.
          </li>
          <li>
            <strong className="text-ink">Calibration:</strong> calls grouped by stated confidence (50–59%, 60–69% … 90–99%),
            comparing the average confidence in each group with how often those calls were right.
          </li>
        </ul>
        <p>
          Only calls made on this site count. Calls from before launch live in the{" "}
          <Link href="/unverified">unverified archive</Link> and are excluded from every number.
        </p>
      </Section>

      <Section id="data" title="Data and privacy">
        <p>
          Prices come from Twelve Data. Times are shown in Toronto time; prices in the currency the stock is listed in
          (CAD on the TSX, USD in the US). Visits are counted with Vercel Web Analytics, which uses no cookies. There are no
          other trackers.
        </p>
      </Section>
    </article>
  );
}
