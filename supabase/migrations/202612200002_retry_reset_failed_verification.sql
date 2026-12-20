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

-- A terminal provider outage must stop automatic retries but remain manually
-- resumable after capacity/configuration has recovered.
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
  v_previous_error_code text;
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
    select j.retryable, j.last_error_code
      into v_previous_retryable, v_previous_error_code
    from public.mission_jobs j
    where j.mission_id = v_mission.id and j.status = 'failed'
    order by j.updated_at desc
    limit 1;

    if coalesce(v_previous_retryable, false) is not true
       and coalesce(v_previous_error_code, '') <> 'free_model_unavailable' then
      raise exception 'mission_not_retryable' using errcode = '22023';
    end if;
  elsif v_mission.status not in ('ready', 'running') then
    raise exception 'mission_not_ready' using errcode = '22023';
  end if;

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
      jsonb_build_object('job_id', v_job.id, 'manual_retry', v_mission.status = 'failed'));

    if v_mission.status = 'failed' then
      update public.mission_steps
      set status = case
            when jsonb_typeof(output->'research'->'results') = 'array'
                 and jsonb_array_length(output->'research'->'results') > 0 then 'ready'
            else 'pending'
          end,
          started_at = null,
          completed_at = null,
          verification = (
            coalesce(verification, '{}'::jsonb)
            - 'execution_lease' - 'lease_started_at' - 'last_error'
            - 'last_error_message' - 'retryable' - 'attempt_count'
            - 'last_attempt_at' - 'status'
          ) || jsonb_build_object('status', 'pending', 'attempt_count', 0)
      where mission_id = v_mission.id
        and status not in ('completed', 'skipped')
        and (status = 'failed' or verification->>'status' = 'failed');

      update public.missions
      set verification = case
        when verification->>'status' in ('report_pending', 'report_generating') then
          (coalesce(verification, '{}'::jsonb)
            - 'execution_lease' - 'lease_started_at' - 'last_error'
            - 'last_error_message' - 'retryable' - 'last_attempt_at')
          || jsonb_build_object('status', 'report_pending', 'attempt_count', 0)
        else verification
      end
      where id = v_mission.id;
    end if;
  end if;

  update public.missions
  set status = 'running'
  where id = v_mission.id and user_id = v_user_id and status in ('ready', 'failed');

  return jsonb_build_object('id', v_job.id, 'status', v_job.status, 'available_at', v_job.available_at);
end;
$body$;
