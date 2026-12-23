-- CTRLON.APP - Production Core (lokale Migration, nicht produktiv freigegeben)
-- Datum: 2026-12-24
--
-- Ergänzt den Produktionskern (nicht destruktiv, idempotent):
--   * Verteiltes Rate-Limiting (rate_limit_buckets + RPC, nur service_role)
--   * Exklusive Missions-Leases + persistente Ausführungsjobs (Wiederaufnahme,
--     Idempotenz, Schutz vor Doppelausführung)
--   * Transaktionale Planspeicherung (RPC ctrlon_save_plan)
--   * Mission Templates (wiederverwendbare Abläufe)
--   * In-App-Benachrichtigungen
--   * Autonomiestufe im Profil + Agenten-Versionierung
--
-- Sicherheitsprinzipien:
--   * RLS auf allen neuen Tabellen, Mandantentrennung über user_id = auth.uid().
--   * Queue-/Lease-/Limiter-Funktionen sind security definer mit festem
--     search_path und ausschließlich für service_role ausführbar.
--   * Schreiben in Benachrichtigungen/Jobs/Leases nur serverseitig.

begin;

-- ---------------------------------------------------------------------------
-- 1) Verteiltes Rate-Limiting
-- ---------------------------------------------------------------------------
create table if not exists public.rate_limit_buckets (
  bucket_key text primary key,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0)
);

alter table public.rate_limit_buckets enable row level security;
revoke all on table public.rate_limit_buckets from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limit_buckets to service_role;

create or replace function public.ctrlon_rate_limit_hit(
  p_key text,
  p_max integer,
  p_window_ms integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_seconds double precision;
  v_window_start timestamptz;
  v_count integer;
  v_retry integer;
begin
  if p_key is null or length(p_key) < 1 or length(p_key) > 300 then
    return jsonb_build_object('allowed', false, 'retry_after_seconds', 60);
  end if;
  if p_max is null or p_max < 1 then p_max := 1; end if;
  if p_window_ms is null or p_window_ms < 1000 then p_window_ms := 1000; end if;

  v_window_seconds := p_window_ms / 1000.0;
  v_window_start := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / v_window_seconds) * v_window_seconds
  );

  insert into public.rate_limit_buckets as b (bucket_key, window_start, request_count)
  values (p_key, v_window_start, 1)
  on conflict (bucket_key) do update
    set window_start = excluded.window_start,
        request_count = case
          when b.window_start = excluded.window_start then b.request_count + 1
          else 1
        end
  returning b.request_count into v_count;

  if random() < 0.01 then
    delete from public.rate_limit_buckets where window_start < now() - interval '1 day';
  end if;

  if v_count > p_max then
    v_retry := greatest(
      1,
      ceil(
        extract(
          epoch from (
            v_window_start + make_interval(secs => v_window_seconds) - clock_timestamp()
          )
        )
      )::int
    );
    return jsonb_build_object('allowed', false, 'retry_after_seconds', v_retry);
  end if;

  return jsonb_build_object('allowed', true, 'retry_after_seconds', 0);
end;
$$;

revoke execute on function public.ctrlon_rate_limit_hit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.ctrlon_rate_limit_hit(text, integer, integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2) Exklusive Missions-Leases (verhindert parallele Doppelausführung)
-- ---------------------------------------------------------------------------
create table if not exists public.mission_leases (
  mission_id uuid primary key references public.missions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  holder text not null check (char_length(holder) between 1 and 120),
  acquired_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_mission_leases_expires on public.mission_leases (expires_at);

alter table public.mission_leases enable row level security;
revoke all on table public.mission_leases from public, anon, authenticated;
grant select, insert, update, delete on table public.mission_leases to service_role;

create or replace function public.ctrlon_acquire_mission_lease(
  p_mission_id uuid,
  p_user_id uuid,
  p_holder text,
  p_ttl_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if p_holder is null or length(p_holder) = 0 then
    return false;
  end if;
  if p_ttl_seconds is null or p_ttl_seconds < 5 then
    p_ttl_seconds := 30;
  end if;

  insert into public.mission_leases (mission_id, user_id, holder, acquired_at, expires_at)
  values (
    p_mission_id,
    p_user_id,
    p_holder,
    now(),
    now() + make_interval(secs => p_ttl_seconds)
  )
  on conflict (mission_id) do update
    set user_id = excluded.user_id,
        holder = excluded.holder,
        acquired_at = now(),
        expires_at = excluded.expires_at
    where public.mission_leases.user_id = p_user_id
      and public.mission_leases.expires_at <= now();

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

create or replace function public.ctrlon_renew_mission_lease(
  p_mission_id uuid,
  p_holder text,
  p_ttl_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if p_ttl_seconds is null or p_ttl_seconds < 5 then
    p_ttl_seconds := 30;
  end if;

  update public.mission_leases
    set expires_at = now() + make_interval(secs => p_ttl_seconds)
    where mission_id = p_mission_id
      and holder = p_holder
      and expires_at > now();

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

create or replace function public.ctrlon_release_mission_lease(
  p_mission_id uuid,
  p_holder text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  delete from public.mission_leases
    where mission_id = p_mission_id and holder = p_holder;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

create or replace function public.ctrlon_reset_stale_steps(
  p_mission_id uuid,
  p_user_id uuid,
  p_holder text
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  -- Nur der aktuelle Lease-Inhaber darf hängengebliebene Schritte zurücksetzen.
  if not exists (
    select 1 from public.mission_leases l
    where l.mission_id = p_mission_id
      and l.user_id = p_user_id
      and l.holder = p_holder
      and l.expires_at > now()
  ) then
    return -1;
  end if;

  update public.mission_steps
    set status = 'pending',
        attempt_count = least(attempt_count + 1, 5),
        updated_at = now()
    where mission_id = p_mission_id
      and user_id = p_user_id
      and status = 'running';

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.ctrlon_acquire_mission_lease(uuid, uuid, text, integer)
  from public, anon, authenticated;
revoke execute on function public.ctrlon_renew_mission_lease(uuid, text, integer)
  from public, anon, authenticated;
revoke execute on function public.ctrlon_release_mission_lease(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.ctrlon_reset_stale_steps(uuid, uuid, text)
  from public, anon, authenticated;

grant execute on function public.ctrlon_acquire_mission_lease(uuid, uuid, text, integer)
  to service_role;
grant execute on function public.ctrlon_renew_mission_lease(uuid, text, integer)
  to service_role;
grant execute on function public.ctrlon_release_mission_lease(uuid, text)
  to service_role;
grant execute on function public.ctrlon_reset_stale_steps(uuid, uuid, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3) Persistente Ausführungsjobs (Wiederaufnahme nach Unterbrechungen)
-- ---------------------------------------------------------------------------
create table if not exists public.execution_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  kind text not null default 'mission_execute' check (kind in ('mission_execute')),
  status text not null default 'queued' check (
    status in ('queued', 'running', 'completed', 'failed', 'cancelled')
  ),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 50),
  available_at timestamptz not null default now(),
  locked_by text,
  locked_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 2000),
  payload_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_execution_jobs_active_mission
  on public.execution_jobs (mission_id)
  where status in ('queued', 'running');

create index if not exists idx_execution_jobs_due
  on public.execution_jobs (status, available_at);

create index if not exists idx_execution_jobs_user
  on public.execution_jobs (user_id, status, created_at desc);

drop trigger if exists trg_execution_jobs_updated_at on public.execution_jobs;
create trigger trg_execution_jobs_updated_at
  before update on public.execution_jobs
  for each row execute function public.ctrlon_set_updated_at();

alter table public.execution_jobs enable row level security;
revoke all on table public.execution_jobs from public, anon, authenticated;
grant select on table public.execution_jobs to authenticated;
grant select, insert, update, delete on table public.execution_jobs to service_role;

drop policy if exists execution_jobs_owner_select on public.execution_jobs;
create policy execution_jobs_owner_select on public.execution_jobs
  for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.ctrlon_claim_execution_job(
  p_worker text,
  p_lease_seconds integer,
  p_user_id uuid default null,
  p_mission_id uuid default null
) returns setof public.execution_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.execution_jobs%rowtype;
begin
  if p_worker is null or length(p_worker) = 0 then
    return;
  end if;
  if p_lease_seconds is null or p_lease_seconds < 10 then
    p_lease_seconds := 60;
  end if;

  -- Abgelaufene Jobs mit erschöpften Versuchen endgültig fehlschlagen.
  update public.execution_jobs
    set status = 'failed',
        last_error = coalesce(last_error, 'max_attempts'),
        locked_by = null,
        locked_until = null,
        updated_at = now()
    where status = 'running'
      and locked_until is not null
      and locked_until <= now()
      and attempts >= max_attempts;

  select * into v_row
  from public.execution_jobs j
  where j.attempts < j.max_attempts
    and (
      (j.status = 'queued' and j.available_at <= now())
      or (
        j.status = 'running'
        and (j.locked_until is null or j.locked_until <= now())
      )
    )
    and (p_user_id is null or j.user_id = p_user_id)
    and (p_mission_id is null or j.mission_id = p_mission_id)
  order by j.available_at asc, j.created_at asc
  limit 1
  for update skip locked;

  if not found then
    return;
  end if;

  update public.execution_jobs
    set status = 'running',
        locked_by = p_worker,
        locked_until = now() + make_interval(secs => p_lease_seconds),
        attempts = attempts + 1,
        updated_at = now()
    where id = v_row.id
    returning * into v_row;

  return next v_row;
end;
$$;

create or replace function public.ctrlon_finish_execution_job(
  p_job_id uuid,
  p_status text,
  p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if p_status not in ('queued', 'completed', 'failed', 'cancelled') then
    return false;
  end if;

  update public.execution_jobs
    set status = p_status,
        last_error = case
          when p_error is null then last_error
          else left(p_error, 2000)
        end,
        locked_by = null,
        locked_until = null,
        attempts = case when p_status = 'queued' then 0 else attempts end,
        available_at = case when p_status = 'queued' then now() else available_at end,
        updated_at = now()
    where id = p_job_id
      and status = 'running';

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke execute on function public.ctrlon_claim_execution_job(text, integer, uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.ctrlon_finish_execution_job(uuid, text, text)
  from public, anon, authenticated;

grant execute on function public.ctrlon_claim_execution_job(text, integer, uuid, uuid)
  to service_role;
grant execute on function public.ctrlon_finish_execution_job(uuid, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 4) Transaktionale Planspeicherung
-- ---------------------------------------------------------------------------
create or replace function public.ctrlon_save_plan(
  p_mission_id uuid,
  p_user_id uuid,
  p_target_status text,
  p_steps jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mission public.missions%rowtype;
  v_version integer;
  v_steps jsonb;
  v_updated public.missions%rowtype;
  v_count integer;
begin
  select * into v_mission
  from public.missions
  where id = p_mission_id and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_mission.status not in ('draft', 'planning', 'awaiting_confirmation') then
    return jsonb_build_object('ok', false, 'code', 'invalid_status');
  end if;

  if p_target_status is null
     or p_target_status not in ('planning', 'awaiting_confirmation') then
    return jsonb_build_object('ok', false, 'code', 'invalid_target_status');
  end if;

  if p_steps is null
     or jsonb_typeof(p_steps) <> 'array'
     or jsonb_array_length(p_steps) < 1
     or jsonb_array_length(p_steps) > 50 then
    return jsonb_build_object('ok', false, 'code', 'invalid_steps');
  end if;

  select coalesce(max(plan_version), 0) + 1 into v_version
  from public.mission_steps
  where mission_id = p_mission_id and user_id = p_user_id;

  insert into public.mission_steps (
    mission_id,
    user_id,
    plan_version,
    step_order,
    title,
    action_type,
    risk_level,
    status,
    capability_id,
    model_slug,
    input_json
  )
  select
    p_mission_id,
    p_user_id,
    v_version,
    (s ->> 'step_order')::integer,
    s ->> 'title',
    s ->> 'action_type',
    coalesce(nullif(s ->> 'risk_level', ''), 'low'),
    'pending',
    nullif(s ->> 'capability_id', '')::uuid,
    nullif(s ->> 'model_slug', ''),
    coalesce(s -> 'input_json', '{}'::jsonb)
  from jsonb_array_elements(p_steps) as s;

  get diagnostics v_count = row_count;

  select jsonb_agg(row_to_json(ms) order by ms.step_order) into v_steps
  from public.mission_steps ms
  where ms.mission_id = p_mission_id
    and ms.user_id = p_user_id
    and ms.plan_version = v_version;

  update public.missions
    set status = p_target_status,
        active_plan_version = v_version
    where id = p_mission_id and user_id = p_user_id
    returning * into v_updated;

  insert into public.audit_events (user_id, mission_id, actor, event_type, payload_json)
  values (
    p_user_id,
    p_mission_id,
    'user',
    'mission.plan_saved',
    jsonb_build_object(
      'plan_version', v_version,
      'step_count', v_count,
      'steps', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'step_order', ms.step_order,
              'action_type', ms.action_type,
              'risk_level', ms.risk_level
            ) order by ms.step_order
          )
          from public.mission_steps ms
          where ms.mission_id = p_mission_id
            and ms.user_id = p_user_id
            and ms.plan_version = v_version
        ),
        '[]'::jsonb
      )
    )
  );

  return jsonb_build_object(
    'ok', true,
    'plan_version', v_version,
    'step_count', v_count,
    'mission', to_jsonb(v_updated),
    'steps', coalesce(v_steps, '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.ctrlon_save_plan(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.ctrlon_save_plan(uuid, uuid, text, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5) Mission Templates (wiederverwendbare Abläufe)
-- ---------------------------------------------------------------------------
create table if not exists public.mission_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  task_type text not null default 'general' check (char_length(task_type) between 1 and 80),
  goal_template text not null check (char_length(trim(goal_template)) between 3 and 4000),
  steps_json jsonb not null default '[]'::jsonb,
  cost_mode text not null default 'free_only' check (
    cost_mode in ('free_only', 'byok_only', 'user_approved_paid')
  ),
  source_mission_id uuid references public.missions (id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mission_templates_user
  on public.mission_templates (user_id, is_active, updated_at desc);

drop trigger if exists trg_mission_templates_updated_at on public.mission_templates;
create trigger trg_mission_templates_updated_at
  before update on public.mission_templates
  for each row execute function public.ctrlon_set_updated_at();

alter table public.mission_templates enable row level security;
revoke all on table public.mission_templates from public, anon, authenticated;
grant select, insert, update, delete on table public.mission_templates to authenticated;
grant select, insert, update, delete on table public.mission_templates to service_role;

drop policy if exists mission_templates_owner_all on public.mission_templates;
create policy mission_templates_owner_all on public.mission_templates
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 6) In-App-Benachrichtigungen
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid references public.missions (id) on delete cascade,
  approval_id uuid references public.approvals (id) on delete set null,
  kind text not null check (
    kind in (
      'approval_required',
      'mission_completed',
      'mission_failed',
      'mission_awaiting_approval',
      'system'
    )
  ),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '' check (char_length(body) <= 2000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, read_at, created_at desc);

alter table public.notifications enable row level security;
revoke all on table public.notifications from public, anon, authenticated;
grant select, update, delete on table public.notifications to authenticated;
grant select, insert, update, delete on table public.notifications to service_role;

drop policy if exists notifications_owner_select on public.notifications;
create policy notifications_owner_select on public.notifications
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists notifications_owner_update on public.notifications;
create policy notifications_owner_update on public.notifications
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists notifications_owner_delete on public.notifications;
create policy notifications_owner_delete on public.notifications
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 7) Profil: Autonomiestufe
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists autonomy_level text not null default 'controlled';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_autonomy_level_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_autonomy_level_check
      check (autonomy_level in ('assisted', 'controlled', 'extended'));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8) Agenten: Versionierung
-- ---------------------------------------------------------------------------
alter table public.agents
  add column if not exists version integer not null default 1;

create or replace function public.ctrlon_bump_agent_version()
returns trigger
language plpgsql
as $$
begin
  new.version := coalesce(old.version, 1) + 1;
  return new;
end;
$$;

drop trigger if exists trg_agents_version on public.agents;
create trigger trg_agents_version
  before update on public.agents
  for each row execute function public.ctrlon_bump_agent_version();

commit;

-- Verifikation (lokal):
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public'
--   and tablename in ('rate_limit_buckets','mission_leases','execution_jobs',
--                     'mission_templates','notifications')
-- order by tablename;
-- Erwartung: rowsecurity = true für alle.
