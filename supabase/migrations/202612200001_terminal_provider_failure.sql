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
  v_retryable boolean;
begin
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
        lease_token = null,
        lease_expires_at = null,
        updated_at = now(),
        completed_at = case when v_mission_status in ('completed', 'partial') then coalesce(completed_at, now()) else completed_at end
    where id = v_job.id returning * into v_job;
    return v_job;
  end if;

  -- A missing free-model pool is an operationally terminal condition for this
  -- run. Do not burn the mission's full worker-claim budget polling it.
  v_retryable := coalesce(p_retryable, false)
    and coalesce(p_error_code, '') not in ('free_model_unavailable', 'provider_not_configured', 'provider_auth_failed');

  if v_retryable and v_job.attempt_count < v_job.max_attempts then
    v_delay_seconds := least(900, (15 * power(2, least(v_job.attempt_count - 1, 6)))::integer);
    update public.mission_jobs
    set status = 'queued',
        available_at = now() + make_interval(secs => v_delay_seconds),
        last_error_code = left(coalesce(p_error_code, 'execution_failed'), 100),
        last_error_at = now(),
        retryable = true,
        lease_token = null,
        lease_expires_at = null,
        updated_at = now()
    where id = v_job.id returning * into v_job;
  else
    update public.mission_jobs
    set status = 'failed',
        last_error_code = left(coalesce(p_error_code, 'execution_failed'), 100),
        last_error_at = now(),
        retryable = false,
        lease_token = null,
        lease_expires_at = null,
        updated_at = now()
    where id = v_job.id returning * into v_job;

    update public.missions
    set status = 'failed'
    where id = v_job.mission_id and status = 'running';
  end if;

  return v_job;
end;
$$;
