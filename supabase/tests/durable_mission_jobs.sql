\set ON_ERROR_STOP on

-- Minimal Supabase-compatible PostgreSQL fixture for the durable queue migration.
create extension if not exists pgcrypto;
create schema if not exists auth;
create table auth.users (id uuid primary key);
create or replace function auth.uid()
returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create table public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  status text not null,
  verification jsonb,
  updated_at timestamptz not null default now()
);
grant all on public.missions to service_role;

create table public.mission_steps (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  status text not null,
  output jsonb,
  verification jsonb,
  started_at timestamptz,
  completed_at timestamptz
);
grant all on public.mission_steps to service_role;

create table public.mission_events (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

grant all on public.mission_events to service_role;

\ir ../migrations/202612160001_durable_mission_jobs.sql
\ir ../migrations/202612200001_terminal_provider_failure.sql
\ir ../migrations/202612200002_retry_reset_failed_verification.sql

insert into auth.users(id) values
 ('11111111-1111-4111-8111-111111111111'),
 ('22222222-2222-4222-8222-222222222222');
insert into public.missions(id,user_id,status) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','ready'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','ready');

-- Authenticated enqueue is owner-scoped and repeat-safe for active jobs.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.enqueue_mission_job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select public.enqueue_mission_job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $$
begin
  if (select count(*) from public.list_my_mission_jobs(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[])) <> 1 then
    raise exception 'owner cannot list own job';
  end if;
  if has_table_privilege(current_user,'public.mission_jobs','select') then
    raise exception 'authenticated role can read queue table directly';
  end if;
end $$;
reset role;

do $$
begin
  if (select count(*) from public.mission_jobs where mission_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 1 then
    raise exception 'enqueue created duplicate active jobs';
  end if;
  if (select count(*) from public.mission_events where mission_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and event_type='mission.execution.queued') <> 1 then
    raise exception 'idempotent enqueue emitted duplicate queue events';
  end if;
end $$;

-- A different user cannot enqueue or inspect the first user's job.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
do $$
begin
  begin
    perform public.enqueue_mission_job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    raise exception 'cross-user enqueue unexpectedly succeeded';
  exception when sqlstate 'P0002' then null;
  end;
  if (select count(*) from public.list_my_mission_jobs(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[])) <> 0 then
    raise exception 'cross-user job visibility detected';
  end if;
end $$;
reset role;

-- Worker claims once, acknowledges a stage, and requeues the same durable job.
set role service_role;
do $$
declare
  j public.mission_jobs%rowtype;
begin
  select * into j from public.claim_next_mission_job('ci-worker-1');
  if j.id is null or j.attempt_count <> 1 or j.lease_token is null then
    raise exception 'first claim did not issue a valid lease';
  end if;
  perform public.acknowledge_mission_job(j.id,j.lease_token);
  if not exists (select 1 from public.mission_jobs where id=j.id and status='queued' and lease_token is null) then
    raise exception 'acknowledge did not safely requeue non-terminal mission';
  end if;

  update public.mission_jobs set available_at=now() where id=j.id;
  select * into j from public.claim_next_mission_job('ci-worker-2');
  if j.id is null or j.attempt_count <> 2 then
    raise exception 'second claim did not advance attempt count';
  end if;
  perform public.fail_mission_job(j.id,j.lease_token,'transient_test_error',true);
  if not exists (select 1 from public.mission_jobs where id=j.id and status='queued' and retryable=true and last_error_code='transient_test_error') then
    raise exception 'retryable failure was not requeued';
  end if;

  update public.mission_jobs set available_at=now() where id=j.id;
  select * into j from public.claim_next_mission_job('ci-worker-3');
  if j.id is null then
    raise exception 'third claim was not available';
  end if;
  update public.missions set status='completed' where id=j.mission_id;
  perform public.acknowledge_mission_job(j.id,j.lease_token);
  if not exists (select 1 from public.mission_jobs where id=j.id and status='completed' and lease_token is null) then
    raise exception 'terminal mission was not reconciled to completed job';
  end if;
end $$;
reset role;

-- A second mission exercises stale lease recovery and the retry ceiling.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.enqueue_mission_job('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
reset role;

set role service_role;
do $$
declare
  j public.mission_jobs%rowtype;
  first_lease uuid;
begin
  select * into j from public.claim_next_mission_job('ci-expiry-worker-1');
  if j.id is null or j.mission_id <> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' then
    raise exception 'second mission was not claimable';
  end if;
  first_lease := j.lease_token;
  update public.mission_jobs
  set lease_expires_at = now() - interval '1 second', max_attempts = 2
  where id = j.id;

  select * into j from public.claim_next_mission_job('ci-expiry-worker-2');
  if j.id is null or j.attempt_count <> 2 or j.lease_token = first_lease then
    raise exception 'expired lease was not safely reclaimed with a new token';
  end if;

  perform public.fail_mission_job(j.id,j.lease_token,'retry_limit_test',true);
  if not exists (
    select 1 from public.mission_jobs
    where id=j.id and status='failed' and retryable=false and lease_token is null
  ) then
    raise exception 'retry ceiling did not terminally fail the job';
  end if;
  if not exists (
    select 1 from public.missions
    where id=j.mission_id and status='failed'
  ) then
    raise exception 'retry ceiling did not terminally fail the mission';
  end if;
end $$;
reset role;

-- Partial mission results are terminal and must not be retried forever.
insert into public.missions(id,user_id,status) values
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','ready');
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.enqueue_mission_job('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
reset role;

set role service_role;
do $partial$
declare
  j public.mission_jobs%rowtype;
begin
  select * into j from public.claim_next_mission_job('ci-partial-worker');
  if j.id is null or j.mission_id <> 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' then
    raise exception 'partial-result mission was not claimable';
  end if;
  update public.missions set status='partial' where id=j.mission_id;
  perform public.acknowledge_mission_job(j.id,j.lease_token);
  if not exists (
    select 1 from public.mission_jobs
    where id=j.id and status='completed' and lease_token is null
  ) then
    raise exception 'partial mission result was not acknowledged as terminal';
  end if;
end $partial$;
reset role;


-- A provider failure that cannot be repaired by waiting is terminal even if
-- an older application worker mistakenly marks it retryable.
insert into public.missions(id,user_id,status) values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111','ready');
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.enqueue_mission_job('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
reset role;

set role service_role;
do $provider$
declare
  j public.mission_jobs%rowtype;
begin
  select * into j from public.claim_next_mission_job('ci-provider-worker');
  if j.id is null or j.mission_id <> 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' then
    raise exception 'provider-failure mission was not claimable';
  end if;
  perform public.fail_mission_job(j.id,j.lease_token,'free_model_unavailable',true);
  if not exists (
    select 1 from public.mission_jobs
    where id=j.id and status='failed' and retryable=false and last_error_code='free_model_unavailable'
  ) then
    raise exception 'unavailable free-model pool was incorrectly retried';
  end if;
  if not exists (
    select 1 from public.missions
    where id=j.mission_id and status='failed'
  ) then
    raise exception 'unavailable free-model pool did not terminally fail mission';
  end if;
end $provider$;
reset role;

insert into public.mission_steps(mission_id,status,output,verification)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','pending','{}'::jsonb,
  '{"status":"failed","attempt_count":3,"last_error":"free_model_unavailable","retryable":false}'::jsonb);

-- Manual retry is allowed after a terminal model outage and resets steps with
-- failed verification metadata, including legacy rows still marked pending.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.enqueue_mission_job('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
reset role;

do $manual_retry$
begin
  if not exists (
    select 1 from public.mission_jobs
    where mission_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'
      and status='queued'
  ) then
    raise exception 'manual retry did not create a fresh job';
  end if;
  if not exists (
    select 1 from public.mission_steps
    where mission_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'
      and status='pending'
      and verification->>'attempt_count'='0'
      and verification->>'last_error' is null
  ) then
    raise exception 'manual retry did not reset the failed step state';
  end if;
end $manual_retry$;

-- Worker-only RPCs are not executable by browser roles.
do $$
begin
  if has_function_privilege('anon','public.claim_next_mission_job(text)','execute')
     or has_function_privilege('authenticated','public.claim_next_mission_job(text)','execute') then
    raise exception 'browser role can execute worker claim RPC';
  end if;
  if has_function_privilege('anon','public.acknowledge_mission_job(uuid,uuid)','execute')
     or has_function_privilege('authenticated','public.fail_mission_job(uuid,uuid,text,boolean)','execute') then
    raise exception 'browser role can execute worker state RPC';
  end if;
end $$;

select 'durable mission queue tests passed' as result;
