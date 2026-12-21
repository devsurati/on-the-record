# On the Record

Dev Surati's public stock-prediction track record. Every call is dated, specific and scored —
wins **and** misses — with timestamps that nobody, including Dev, can fake or edit.

> Personal forecasts for educational purposes. Not investment advice.

## The honesty rules

1. **The clock is the database's.** `created_at` is set by Postgres (`now()`) inside a trigger;
   any value a client sends is overwritten.
2. **The price is the server's.** `price_at_call` (and the benchmark's price) are fetched from
   Twelve Data by the server at insert time. The admin form has no price field, and nobody —
   the owner included — can insert straight through the database API.
3. **Locked on insert.** A Postgres trigger rejects any change to ticker, exchange, prices, type,
   direction, target, deadline, confidence, thesis, kill criteria, created_at or the
   unverified flag — for every role, including the service role and the database owner.
   The only field that ever changes is `status`, `open → resolved`, and only when an outcome is written.
4. **Nothing is deleted.** Triggers reject `DELETE` and `TRUNCATE` on predictions, outcomes and the audit log.
5. **Everything is logged, publicly.** Every insert/update on predictions and outcomes writes the old
   and new values to `audit_log`, which is append-only and readable by anyone.
6. **Scoring is mechanical.** Outcomes are written only by the daily scoring job, from official closes.
   If data is missing, the job logs it and retries the next day. It never guesses a price.
7. **Pre-launch calls don't count.** Calls made before launch are stored with `is_unverified = true`,
   shown in a separate archive, and excluded from every statistic.

What this can't stop: whoever controls the Supabase project could, as a database superuser, drop the
triggers. The migrations in this repo are the public statement of the rules, and the audit log's ids
are sequential, so gaps would show.

## Stack

Next.js (App Router, TypeScript, Tailwind) on Vercel · Supabase Postgres + Auth (magic link) ·
Twelve Data prices · Vercel Web Analytics (cookieless, no other trackers).

## Database

Migrations in [`supabase/migrations`](supabase/migrations), applied in filename order:

| File | What it does |
| --- | --- |
| `…100_core_schema.sql` | `predictions`, `outcomes`, `audit_log` tables and constraints |
| `…200_lock_triggers.sql` | Insert rules, lock trigger, no-delete/no-truncate, write-once outcomes, audit trigger |
| `…300_rls.sql` | RLS on every table: public read-only; writes only via the server's service role |
| `…400_scoring_runs.sql` | Public, append-only log of every scoring run and failure |

Who can write:

| Table | anon | signed-in user (incl. owner) | server (service role) |
| --- | --- | --- | --- |
| predictions | read | read | insert (after verifying the owner's session and fetching the price); `status` only via outcome |
| outcomes | read | read | insert once, by the scoring job |
| audit_log | read | read | none (trigger only) |

## Scoring

Runs daily at 5:30 pm America/Toronto (Vercel Cron). For every open prediction whose deadline has passed:

- **Close on deadline** = the official close on the deadline, or the last trading day before it (at most 6 days back; otherwise it's an error and retried).
- **direction** — correct if that close is above (`up`) / below (`down`) `price_at_call`. Unchanged = wrong.
- **target_price** — correct if any daily **high** (`up`) / **low** (`down`) reached the target on a full
  trading day after the call day, up to the deadline. The call day itself is excluded because its high/low may have happened before the call.
- **vs_benchmark** — correct if the stock's return beat (`up`) / trailed (`down`) the benchmark's
  (XIC.TO for TSX names, SPY for US names) over the same window.
- Every outcome stores stock return, benchmark return and excess return (stock − benchmark).

How the job runs ([`src/lib/scoring-job.ts`](src/lib/scoring-job.ts), route `/api/cron/score`):

- **Schedule:** `30 22 * * *` UTC in [`vercel.json`](vercel.json) = 5:30 pm Toronto in winter, 6:30 pm in summer
  (Vercel cron is UTC-only; both are after the 4 pm close). The route requires `Authorization: Bearer $CRON_SECRET`.
- **Same-day deadlines** are only scored after 5 pm Toronto, so a manual run at noon can't use an intraday price.
- **Prices:** Twelve Data daily bars, by exchange MIC (`XTSE` for TSX, `XNAS`, `XNYS`, `ARCX`…). Benchmarks: `XIC` on
  `XTSE`, `SPY` on `ARCX`. Returns are price returns (dividends not included).
- **Stock splits:** daily bars are split-adjusted; the live `price_at_call` isn't. The job compares adjusted and
  raw closes on the call day and scales the call price (and target) by that factor, so a split mid-call can't flip a
  result. `close_on_deadline` is stored as printed that day.
- **Failures:** any missing bar or API error → the call stays open, the error is logged, the next run retries. A
  429 (rate limit) stops the run; at most 25 calls are scored per run, the rest wait for the next one.
- **Run log:** every run writes one row to `scoring_runs` (public, append-only): status, counts, each error, ids resolved.

Live check without touching the database: `npm run sample` scores hypothetical calls on SHOP (TSX), RY (TSX)
and AAPL (NASDAQ) with real Twelve Data prices.

Scorecard (verified, resolved calls only): total calls, hit rate, average stock vs benchmark return,
average excess return (raw, and as if each call were acted on — long for up, short for down),
**Brier score** = mean of (confidence − outcome)², and **calibration** by confidence bucket
(50–59 … 90–99): stated confidence vs actual hit rate. Code: [`src/lib/scoring.ts`](src/lib/scoring.ts).

## Pages

| Path | What it shows |
| --- | --- |
| `/` | Scorecard: resolved calls, hit rate, avg stock vs benchmark return, avg excess return, Brier score, calibration chart, latest calls |
| `/predictions` | Every verified call, with filters: open / resolved / correct / wrong, and ticker |
| `/predictions/[id]` | Full locked record, outcome, price chart from call to deadline, and the call's audit-log entries |
| `/methodology` | Locking, the no-delete rule, scoring, data source |
| `/unverified` | Pre-launch calls, clearly labelled, excluded from every statistic |

Public pages read with the anon key only (RLS: read-only) and cache for a minute; the scoring job refreshes
them after each run. Times are shown in America/Toronto; prices in the listing currency (CAD for TSX, USD for US).
Traffic is counted with Vercel Web Analytics (cookieless); there are no other trackers.

## Admin (adding a call)

`/admin` is the only way to add a prediction.

1. **Sign in** with a one-time email link (Supabase magic link). The form only emails `OWNER_EMAIL`; any other
   address gets the same "check your inbox" reply and no email. Being signed in is not enough: the server also
   requires the account id to equal `OWNER_USER_ID`. The first time you sign in, the page shows your account id
   so you can set `OWNER_USER_ID`.
2. **Fill in the form.** There is no price field. Ticker, exchange, type, direction, target (for target calls),
   deadline, confidence 50–99, thesis (≤ 280 characters), kill criteria.
3. **Review.** The server checks everything and fetches the current price, then shows a confirmation screen:
   *"This cannot be edited or deleted."*
4. **Save permanently.** The server checks the owner again, fetches the price again (that price is the one that
   counts), refuses an identical call saved in the last 10 minutes (double-click guard), and inserts with the
   service role. The database sets the id, timestamp and status. You land on the new call's public page.

**Pre-launch calls:** tick "Pre-launch call" and give the date it was originally made. Its price is that day's
official close (fetched by the server), it is marked unverified, shown only in the archive, and never counted.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in values
npm test                     # DB rule tests (real Postgres via PGlite) + scoring math
npm run dev
npm run dev:demo             # same, with built-in sample calls (development only, bannered)
```

`dev:demo` uses fixtures from `src/lib/demo.ts` so pages can be designed before real calls exist. It is
switched off in every production build (it requires `NODE_ENV !== "production"`), and every page shows a
"Demo data" banner while it is on.

The DB tests run every migration against a real Postgres (PGlite) with stand-ins for Supabase's
`anon` / `authenticated` / `service_role` roles and `auth.uid()`, then prove: locked fields can't change,
deletes fail, anon and non-owners can't insert, client timestamps are ignored, outcomes are write-once,
and the audit log records everything and refuses edits.

## Environment variables

See [`.env.example`](.env.example). Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `TWELVE_DATA_API_KEY`,
`CRON_SECRET`) live only in Vercel env vars. `OWNER_USER_ID` and `OWNER_EMAIL` decide who can sign in and add calls. Nothing secret is committed or sent to the browser.
