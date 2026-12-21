-- On the Record: row-level security and grants.
--
-- Public (anon) and signed-in users can only READ.
-- Writes happen only on the server, with the service-role key, which never reaches the browser:
--   * predictions: inserted by the /admin server action AFTER it checks that the signed-in
--     user's id equals OWNER_USER_ID, and after it fetches price_at_call from Twelve Data.
--     Nobody, the owner included, can insert straight through the API, so a price can't be typed in.
--   * outcomes: inserted only by the daily scoring job.
--   * audit_log: written only by the security-definer audit trigger.
-- The lock / no-delete triggers apply to the service role too.

alter table public.predictions enable row level security;
alter table public.outcomes    enable row level security;
alter table public.audit_log   enable row level security;

alter table public.predictions force row level security;
alter table public.outcomes    force row level security;
alter table public.audit_log   force row level security;

-- Start from nothing, then grant exactly what is needed.
revoke all on public.predictions, public.outcomes, public.audit_log from anon, authenticated, service_role;
revoke all on sequence public.audit_log_id_seq from anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;

grant select on public.predictions, public.outcomes, public.audit_log to anon, authenticated, service_role;
grant insert on public.predictions to service_role;
-- status is the only column that can ever change (open -> resolved, via the outcome trigger).
grant update (status) on public.predictions to service_role;
grant insert on public.outcomes to service_role;

-- Read policies: everything is public.
create policy "public read predictions" on public.predictions for select to anon, authenticated, service_role using (true);
create policy "public read outcomes"    on public.outcomes    for select to anon, authenticated, service_role using (true);
create policy "public read audit_log"   on public.audit_log   for select to anon, authenticated, service_role using (true);

-- Write policies: server only.
create policy "server inserts predictions" on public.predictions for insert to service_role with check (true);
create policy "server resolves predictions" on public.predictions for update to service_role using (status = 'open') with check (status = 'resolved');
create policy "scoring job inserts outcomes" on public.outcomes for insert to service_role with check (true);

-- Trigger helper functions are not callable through the API.
revoke all on all functions in schema private from public, anon, authenticated, service_role;
