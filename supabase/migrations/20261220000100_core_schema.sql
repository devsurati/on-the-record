-- On the Record: core schema
-- predictions, outcomes, audit_log. Lock rules live in the next migration, RLS in the one after.


-- Private schema: not exposed through the Supabase API.
create schema if not exists private;
revoke all on schema private from public;

create table public.predictions (
  id                      uuid primary key default gen_random_uuid(),
  created_at              timestamptz not null default now(),
  ticker                  text not null check (ticker ~ '^[A-Z0-9.\-]{1,12}$'),
  exchange                text not null check (exchange in ('TSX', 'TSXV', 'NYSE', 'NASDAQ', 'NYSE American', 'NYSE Arca')),
  price_at_call           numeric(14, 4) not null check (price_at_call > 0),
  benchmark               text not null check (benchmark in ('XIC.TO', 'SPY')),
  benchmark_price_at_call numeric(14, 4) not null check (benchmark_price_at_call > 0),
  prediction_type         text not null check (prediction_type in ('direction', 'target_price', 'vs_benchmark')),
  direction               text not null check (direction in ('up', 'down')),
  target_price            numeric(14, 4) check (target_price is null or target_price > 0),
  deadline                date not null,
  confidence_pct          smallint not null check (confidence_pct between 50 and 99),
  thesis                  text not null check (char_length(thesis) between 1 and 280),
  kill_criteria           text not null check (char_length(btrim(kill_criteria)) > 0),
  status                  text not null default 'open' check (status in ('open', 'resolved')),
  is_unverified           boolean not null default false,
  -- Only for pre-launch (unverified) calls: the date the call was originally made.
  claimed_call_date       date,

  constraint target_matches_type check (
    (prediction_type = 'target_price') = (target_price is not null)
  ),
  constraint claimed_date_only_for_unverified check (
    claimed_call_date is null or is_unverified
  ),
  constraint benchmark_matches_exchange check (
    benchmark = case when exchange in ('TSX', 'TSXV') then 'XIC.TO' else 'SPY' end
  )
);

create index predictions_status_deadline_idx on public.predictions (status, deadline);
create index predictions_ticker_idx on public.predictions (ticker);

create table public.outcomes (
  prediction_id        uuid primary key references public.predictions (id) on delete restrict,
  resolved_at          timestamptz not null default now(),
  close_on_deadline    numeric(14, 4) not null check (close_on_deadline > 0),
  -- The trading day whose close was used (the deadline, or the last trading day before it).
  close_date           date not null,
  stock_return_pct     numeric(10, 4) not null,
  benchmark_return_pct numeric(10, 4) not null,
  excess_return_pct    numeric(10, 4) not null,
  correct              boolean not null
);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  table_name  text not null,
  operation   text not null,
  row_id      uuid not null,
  old_values  jsonb,
  new_values  jsonb,
  actor       uuid,
  db_role     text not null
);

create index audit_log_row_idx on public.audit_log (row_id, at);
