-- Durable, browser-independent mission execution queue.
-- Additive migration. Apply only after the application worker is ready for coordinated rollout.

create table if not exists public.mission_jobs (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'paused', 'completed', 'failed', 'cancelled')),
  available_at timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 30 check (max_attempts between 1 and 50),
  last_error_code text,
  last_error_at timestamptz,
  retryable boolean not null default true,
  lease_token uuid,
  lease_expires_at timestamptz,
  claimed_at timestamptz,
  worker_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists mission_jobs_due_idx
  on public.mission_jobs (available_at, created_at)
  where status = 'queued';

create index if not exists mission_jobs_expired_lease_idx
  on public.mission_jobs (lease_expires_at)
  where status = 'running';

create unique index if not exists mission_jobs_one_active_per_mission_idx
  on public.mission_jobs (mission_id)
  where status in ('queued', 'running');

alter table public.mission_jobs enable row level security;
revoke all on public.mission_jobs from anon, authenticated;
grant all on public.mission_jobs to service_role;

create or replace function public.enqueue_mission_job(p_mission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $body$
declare
  v_user_id uuid := auth.uid();
  v_mission public.missions%rowtype;
  v_job public.mission_jobs%rowtype;
  v_previous_retryable boolean;
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select * into v_mission
  from public.missions
  where id = p_mission_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'mission_not_found' using errcode = 'P0002';
  end if;

  if v_mission.status = 'failed' then
    select j.retryable into v_previous_retryable
    from public.mission_jobs j
    where j.mission_id = v_mission.id and j.status = 'failed'
    order by j.updated_at desc
    limit 1;

    if coalesce(v_previous_retryable, false) is not true then
      raise exception 'mission_not_retryable' using errcode = '22023';
    end if;
  elsif v_mission.status not in ('ready', 'running') then
    raise exception 'mission_not_ready' using errcode = '22023';
  end if;

  -- The mission row lock serializes enqueue requests for this mission.
  -- Reuse an active job without changing its retry backoff or emitting a
  -- duplicate queue event. Create a fresh job only when none is active.
  select * into v_job
  from public.mission_jobs
  where mission_id = v_mission.id and status in ('queued', 'running')
  order by created_at desc
  limit 1
  for update;

  if not found then
    insert into public.mission_jobs (mission_id, user_id, status, available_at)
    values (v_mission.id, v_user_id, 'queued', now())
    returning * into v_job;

    insert into public.mission_events (mission_id, user_id, event_type, payload)
    values (v_mission.id, v_user_id, 'mission.execution.queued',
      jsonb_build_object('job_id', v_job.id));
  end if;

  update public.missions
  set status = 'running'
  where id = v_mission.id and user_id = v_user_id and status in ('ready', 'failed');

  return jsonb_build_object(
    'id', v_job.id,
    'status', v_job.status,
    'available_at', v_job.available_at
  );
end;
$body$;

create or replace function public.list_my_mission_jobs(p_mission_ids uuid[])
returns table (
  mission_id uuid,
  status text,
  available_at timestamptz,
  attempt_count integer,
  last_error_code text,
  last_error_at timestamptz,
  updated_at timestamptz,
  retryable boolean
)
language sql
security definer
set search_path = pg_catalog, public
as $body$
  select j.mission_id, j.status, j.available_at, j.attempt_count,
         j.last_error_code, j.last_error_at, j.updated_at, j.retryable
  from public.mission_jobs j
  where j.user_id = auth.uid()
    and j.mission_id = any(coalesce(p_mission_ids, '{}'::uuid[]))
  order by j.updated_at desc;
$body$;

create or replace function public.claim_next_mission_job(p_worker_id text)
returns public.mission_jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.mission_jobs%rowtype;
begin
  if p_worker_id is null or length(trim(p_worker_id)) = 0 or length(p_worker_id) > 120 then
    raise exception 'invalid_worker_id' using errcode = '22023';
  end if;

  -- A mission may have reached a terminal state just before its worker died.
  -- Reconcile those expired jobs before claiming new work.
  with locked_missions as materialized (
    select m.id, m.status
    from public.missions m
    where m.status in ('completed', 'cancelled', 'paused', 'failed')
      and exists (
        select 1 from public.mission_jobs j
        where j.mission_id = m.id
          and j.status = 'running'
          and j.lease_expires_at < now()
      )
    for update
  )
  update public.mission_jobs j
  set status = case
        when m.status = 'completed' then 'completed'
        when m.status = 'cancelled' then 'cancelled'
        when m.status = 'paused' then 'paused'
        when m.status = 'failed' then 'failed'
        else j.status
      end,
      completed_at = case when m.status = 'completed' then coalesce(j.completed_at, now()) else j.completed_at end,
      retryable = case when m.status = 'failed' then false else j.retryable end,
      lease_token = null,
      lease_expires_at = null,
      updated_at = now()
  from locked_missions m
  where j.mission_id = m.id
    and j.status = 'running'
    and j.lease_expires_at < now();

  -- Keep the global lock order mission -> job. Enqueue and terminal
  -- transitions lock the mission first; exhaustion must do the same.
  update public.missions m
  set status = 'failed'
  where m.status = 'running'
    and exists (
      select 1
      from public.mission_jobs j
      where j.mission_id = m.id
        and j.status = 'running'
        and j.lease_expires_at < now()
        and j.attempt_count >= j.max_attempts
    );

  update public.mission_jobs
  set status = 'failed',
      last_error_code = 'lease_expired_retry_limit',
      last_error_at = now(),
      retryable = false,
      lease_token = null,
      lease_expires_at = null,
      updated_at = now()
  where status = 'running'
    and lease_expires_at < now()
    and attempt_count >= max_attempts;

  select j.* into v_job
  from public.mission_jobs j
  join public.missions m on m.id = j.mission_id
  where m.status = 'running'
    and (
      (j.status = 'queued' and j.available_at <= now())
      or (j.status = 'running' and j.lease_expires_at < now())
    )
    and j.attempt_count < j.max_attempts
  order by j.available_at, j.created_at
  limit 1
  for update of j skip locked;

  if not found then
    return null;
  end if;

  update public.mission_jobs
  set status = 'running',
      attempt_count = attempt_count + 1,
      lease_token = gen_random_uuid(),
      lease_expires_at = now() + interval '90 seconds',
      claimed_at = now(),
      worker_id = p_worker_id,
      updated_at = now()
  where id = v_job.id
  returning * into v_job;

  return v_job;
end;
$$;

create or replace function public.acknowledge_mission_job(
  p_job_id uuid,
  p_lease_token uuid
)
returns public.mission_jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.mission_jobs%rowtype;
  v_mission_id uuid;
  v_mission_status text;
begin
  -- Read the immutable relationship first, then lock mission -> job.
  -- Revalidate the lease after both locks have been acquired.
  select j.mission_id into v_mission_id
  from public.mission_jobs j
  where j.id = p_job_id;

  if not found then
    raise exception 'job_lease_lost' using errcode = '40001';
  end if;

  select m.status into v_mission_status
  from public.missions m where m.id = v_mission_id
  for update;

  select j.* into v_job
  from public.mission_jobs j
  where j.id = p_job_id and j.status = 'running' and j.lease_token = p_lease_token
  for update;

  if not found then
    raise exception 'job_lease_lost' using errcode = '40001';
  end if;

  if v_mission_status = 'completed' then
    update public.mission_jobs
    set status = 'completed', completed_at = now(), lease_token = null,
        lease_expires_at = null, updated_at = now()
    where id = v_job.id returning * into v_job;
  elsif v_mission_status = 'paused' then
    update public.mission_jobs
    set status = 'paused', lease_token = null, lease_expires_at = null, updated_at = now()
    where id = v_job.id returning * into v_job;
  elsif v_mission_status in ('cancelled', 'failed', 'partial') then
    update public.mission_jobs
    set status = case
          when v_mission_status = 'cancelled' then 'cancelled'
          when v_mission_status = 'failed' then 'failed'
          else 'completed'
        end,
        retryable = case when v_mission_status = 'failed' then false else retryable end,
        lease_token = null, lease_expires_at = null, updated_at = now()
    where id = v_job.id returning * into v_job;
  else
    update public.mission_jobs
    set status = 'queued', available_at = now() + interval '5 seconds',
        lease_token = null, lease_expires_at = null, updated_at = now()
    where id = v_job.id returning * into v_job;
  end if;

  return v_job;
end;
$$;

create or replace function public.fail_mission_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_error_code text,
  p_retryable boolean default true
)
returns public.mission_jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.mission_jobs%rowtype;
  v_mission_id uuid;
  v_mission_status text;
  v_delay_seconds integer;
begin
  -- Read the immutable relationship first, then lock mission -> job.
  -- Revalidate the lease after both locks have been acquired.
  select j.mission_id into v_mission_id
  from public.mission_jobs j
  where j.id = p_job_id;

  if not found then
    raise exception 'job_lease_lost' using errcode = '40001';
  end if;

  select m.status into v_mission_status
  from public.missions m where m.id = v_mission_id
  for update;

  select j.* into v_job
  from public.mission_jobs j
  where j.id = p_job_id and j.status = 'running' and j.lease_token = p_lease_token
  for update;

  if not found then
    raise exception 'job_lease_lost' using errcode = '40001';
  end if;

  if v_mission_status in ('paused', 'cancelled', 'completed', 'failed', 'partial') then
    update public.mission_jobs
    set status = case
          when v_mission_status = 'completed' then 'completed'
          when v_mission_status = 'cancelled' then 'cancelled'
          when v_mission_status = 'failed' then 'failed'
          when v_mission_status = 'partial' then 'completed'
          else 'paused'
        end,
        retryable = case when v_mission_status = 'failed' then false else retryable end,
        lease_token = null, lease_expires_at = null, updated_at = now(),
        completed_at = case when v_mission_status in ('completed', 'partial') then coalesce(completed_at, now()) else completed_at end
    where id = v_job.id returning * into v_job;
    return v_job;
  end if;

  if p_retryable and v_job.attempt_count < v_job.max_attempts then
    v_delay_seconds := least(900, (15 * power(2, least(v_job.attempt_count - 1, 6)))::integer);
    update public.mission_jobs
    set status = 'queued',
        available_at = now() + make_interval(secs => v_delay_seconds),
        last_error_code = left(coalesce(p_error_code, 'execution_failed'), 100),
        last_error_at = now(), retryable = true, lease_token = null, lease_expires_at = null,
        updated_at = now()
    where id = v_job.id returning * into v_job;
  else
    update public.mission_jobs
    set status = 'failed',
        last_error_code = left(coalesce(p_error_code, 'execution_failed'), 100),
        last_error_at = now(), retryable = false, lease_token = null, lease_expires_at = null,
        updated_at = now()
    where id = v_job.id returning * into v_job;

    update public.missions
    set status = 'failed'
    where id = v_job.mission_id and status = 'running';
  end if;

  return v_job;
end;
$$;

revoke all on function public.enqueue_mission_job(uuid) from public, anon;
grant execute on function public.enqueue_mission_job(uuid) to authenticated;

revoke all on function public.list_my_mission_jobs(uuid[]) from public, anon;
grant execute on function public.list_my_mission_jobs(uuid[]) to authenticated;

revoke all on function public.claim_next_mission_job(text) from public, anon, authenticated;
grant execute on function public.claim_next_mission_job(text) to service_role;

revoke all on function public.acknowledge_mission_job(uuid, uuid) from public, anon, authenticated;
grant execute on function public.acknowledge_mission_job(uuid, uuid) to service_role;

revoke all on function public.fail_mission_job(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.fail_mission_job(uuid, uuid, text, boolean) to service_role;
