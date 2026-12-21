-- On the Record: lock rules, no-delete rules, audit trail.
-- These run for EVERY role, including service_role. Row-level security does not apply to
-- triggers, so nothing in the app (or with the app's keys) can get around them.

-- ---------------------------------------------------------------------------
-- predictions: insert
-- ---------------------------------------------------------------------------
create or replace function private.predictions_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  today_toronto date := (now() at time zone 'America/Toronto')::date;
begin
  -- The database owns the clock and the id. Anything a client sends is overwritten.
  new.id         := gen_random_uuid();
  new.created_at := now();
  new.status     := 'open';

  if new.prediction_type = 'target_price' then
    if new.direction = 'up' and new.target_price <= new.price_at_call then
      raise exception 'An "up" target must be above the price at call (% <= %)', new.target_price, new.price_at_call
        using errcode = 'check_violation';
    end if;
    if new.direction = 'down' and new.target_price >= new.price_at_call then
      raise exception 'A "down" target must be below the price at call (% >= %)', new.target_price, new.price_at_call
        using errcode = 'check_violation';
    end if;
  end if;

  if new.is_unverified then
    if new.claimed_call_date is null then
      raise exception 'Unverified (pre-launch) calls need claimed_call_date' using errcode = 'check_violation';
    end if;
    if new.deadline <= new.claimed_call_date then
      raise exception 'Deadline must be after the claimed call date' using errcode = 'check_violation';
    end if;
  else
    if new.deadline <= today_toronto then
      raise exception 'Deadline must be after today (America/Toronto)' using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

create trigger predictions_before_insert
  before insert on public.predictions
  for each row execute function private.predictions_before_insert();

-- ---------------------------------------------------------------------------
-- predictions: update. Only status may change, and only open -> resolved once an outcome exists.
-- ---------------------------------------------------------------------------
create or replace function private.predictions_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id                      is distinct from old.id
  or new.created_at              is distinct from old.created_at
  or new.ticker                  is distinct from old.ticker
  or new.exchange                is distinct from old.exchange
  or new.price_at_call           is distinct from old.price_at_call
  or new.benchmark               is distinct from old.benchmark
  or new.benchmark_price_at_call is distinct from old.benchmark_price_at_call
  or new.prediction_type         is distinct from old.prediction_type
  or new.direction               is distinct from old.direction
  or new.target_price            is distinct from old.target_price
  or new.deadline                is distinct from old.deadline
  or new.confidence_pct          is distinct from old.confidence_pct
  or new.thesis                  is distinct from old.thesis
  or new.kill_criteria           is distinct from old.kill_criteria
  or new.is_unverified           is distinct from old.is_unverified
  or new.claimed_call_date       is distinct from old.claimed_call_date
  then
    raise exception 'Prediction % is locked: its fields can never be changed', old.id
      using errcode = 'insufficient_privilege';
  end if;

  if new.status is distinct from old.status then
    if not (old.status = 'open' and new.status = 'resolved') then
      raise exception 'Status can only move from open to resolved' using errcode = 'insufficient_privilege';
    end if;
    if not exists (select 1 from public.outcomes o where o.prediction_id = new.id) then
      raise exception 'A prediction is resolved only by inserting its outcome' using errcode = 'insufficient_privilege';
    end if;
  end if;

  return new;
end;
$$;

create trigger predictions_before_update
  before update on public.predictions
  for each row execute function private.predictions_before_update();

-- ---------------------------------------------------------------------------
-- outcomes: write-once, only after the deadline, and resolving flips the parent's status.
-- ---------------------------------------------------------------------------
create or replace function private.outcomes_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p public.predictions%rowtype;
begin
  new.resolved_at := now();

  select * into p from public.predictions where id = new.prediction_id for update;
  if not found then
    raise exception 'No prediction %', new.prediction_id using errcode = 'foreign_key_violation';
  end if;
  if p.status <> 'open' then
    raise exception 'Prediction % is already resolved', p.id using errcode = 'unique_violation';
  end if;
  if p.deadline > (now() at time zone 'America/Toronto')::date then
    raise exception 'Prediction % cannot be scored before its deadline (%)', p.id, p.deadline
      using errcode = 'check_violation';
  end if;
  if new.close_date > p.deadline then
    raise exception 'close_date must be on or before the deadline' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger outcomes_before_insert
  before insert on public.outcomes
  for each row execute function private.outcomes_before_insert();

create or replace function private.outcomes_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.predictions set status = 'resolved' where id = new.prediction_id;
  return null;
end;
$$;

-- Named so it fires after outcomes_audit (same-event triggers run in name order).
create trigger outcomes_resolve_parent
  after insert on public.outcomes
  for each row execute function private.outcomes_after_insert();

-- ---------------------------------------------------------------------------
-- Nothing is ever deleted or rewritten.
-- ---------------------------------------------------------------------------
create or replace function private.reject_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% on % is not allowed: this record is permanent', tg_op, tg_table_name
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger predictions_no_delete
  before delete on public.predictions
  for each row execute function private.reject_change();
create trigger predictions_no_truncate
  before truncate on public.predictions
  for each statement execute function private.reject_change();

create trigger outcomes_no_update_delete
  before update or delete on public.outcomes
  for each row execute function private.reject_change();
create trigger outcomes_no_truncate
  before truncate on public.outcomes
  for each statement execute function private.reject_change();

create trigger audit_log_append_only
  before update or delete on public.audit_log
  for each row execute function private.reject_change();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.reject_change();

-- ---------------------------------------------------------------------------
-- Audit: every insert/update on predictions and outcomes, old and new values.
-- ---------------------------------------------------------------------------
create or replace function private.write_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
begin
  -- Read through jsonb: plpgsql would reject new.prediction_id on predictions rows.
  rid := (to_jsonb(new) ->> case tg_table_name when 'outcomes' then 'prediction_id' else 'id' end)::uuid;

  insert into public.audit_log (table_name, operation, row_id, old_values, new_values, actor, db_role)
  values (
    tg_table_name,
    tg_op,
    rid,
    case when tg_op = 'UPDATE' then to_jsonb(old) end,
    to_jsonb(new),
    auth.uid(),
    coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user)
  );
  return null;
end;
$$;

create trigger predictions_audit
  after insert or update on public.predictions
  for each row execute function private.write_audit();

create trigger outcomes_audit
  after insert or update on public.outcomes
  for each row execute function private.write_audit();
