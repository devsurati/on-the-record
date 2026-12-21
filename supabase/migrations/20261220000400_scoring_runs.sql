-- On the Record: a public, append-only log of every scoring job run and every failure.

create table public.scoring_runs (
  id           bigint generated always as identity primary key,
  started_at   timestamptz not null,
  finished_at  timestamptz not null default now(),
  trigger      text not null check (trigger in ('cron', 'manual')),
  status       text not null check (status in ('ok', 'partial', 'failed', 'skipped')),
  due_count    integer not null default 0,
  resolved     integer not null default 0,
  failed       integer not null default 0,
  -- [{prediction_id, ticker, error}] for every prediction that could not be scored this run.
  errors       jsonb not null default '[]'::jsonb,
  -- Ids resolved in this run.
  resolved_ids uuid[] not null default '{}',
  note         text
);

create index scoring_runs_started_idx on public.scoring_runs (started_at desc);

create trigger scoring_runs_append_only
  before update or delete on public.scoring_runs
  for each row execute function private.reject_change();
create trigger scoring_runs_no_truncate
  before truncate on public.scoring_runs
  for each statement execute function private.reject_change();

alter table public.scoring_runs enable row level security;
alter table public.scoring_runs force row level security;

revoke all on public.scoring_runs from anon, authenticated, service_role;
grant select on public.scoring_runs to anon, authenticated, service_role;
grant insert on public.scoring_runs to service_role;

create policy "public read scoring_runs" on public.scoring_runs for select to anon, authenticated, service_role using (true);
create policy "scoring job logs runs" on public.scoring_runs for insert to service_role with check (true);
