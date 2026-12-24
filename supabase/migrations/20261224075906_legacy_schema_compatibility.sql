-- Additive compatibility layer for the pre-existing production schema.
-- Existing mission, step, agent and profile rows are retained.
begin;
alter table public.missions
  add column if not exists task_type text not null default 'general',
  add column if not exists cost_mode text not null default 'free_only',
  add column if not exists context_json jsonb not null default '{}'::jsonb,
  add column if not exists active_plan_version integer not null default 1;
update public.missions set context_json=coalesce(input_context,'{}'::jsonb)
where context_json='{}'::jsonb and input_context is not null;
alter table public.missions drop constraint if exists missions_autonomy_level_check;
update public.missions set autonomy_level=case autonomy_level
  when 'manual' then 'assisted' when 'supervised' then 'controlled'
  when 'autonomous' then 'extended' else autonomy_level end;
alter table public.missions add constraint missions_autonomy_level_check
  check (autonomy_level in ('assisted','controlled','extended'));
alter table public.missions drop constraint if exists missions_status_check;
alter table public.missions add constraint missions_status_check check (status in (
  'draft','planning','awaiting_confirmation','awaiting_approval','ready',
  'running','paused','completed','partial','failed','cancelled'));
alter table public.mission_steps
  add column if not exists user_id uuid,
  add column if not exists plan_version integer not null default 1,
  add column if not exists step_order integer,
  add column if not exists action_type text not null default 'analyze',
  add column if not exists risk_level text not null default 'low',
  add column if not exists capability_id uuid,
  add column if not exists model_slug text,
  add column if not exists input_json jsonb not null default '{}'::jsonb,
  add column if not exists output_json jsonb,
  add column if not exists error_json jsonb,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists updated_at timestamptz not null default now();
update public.mission_steps s set user_id=m.user_id
from public.missions m where s.mission_id=m.id and s.user_id is null;
update public.mission_steps set step_order=position+1 where step_order is null;
update public.mission_steps set input_json=coalesce(input,'{}'::jsonb)
where input_json='{}'::jsonb and input is not null;
update public.mission_steps set output_json=output where output_json is null and output is not null;
update public.mission_steps set updated_at=created_at where updated_at is null;
alter table public.mission_steps alter column user_id set not null, alter column step_order set not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='mission_steps_user_id_fkey'
    and conrelid='public.mission_steps'::regclass) then
    alter table public.mission_steps add constraint mission_steps_user_id_fkey
      foreign key(user_id) references auth.users(id) on delete cascade;
  end if;
  if not exists(select 1 from pg_constraint where conname='mission_steps_mission_plan_order_key'
    and conrelid='public.mission_steps'::regclass) then
    alter table public.mission_steps add constraint mission_steps_mission_plan_order_key
      unique(mission_id,plan_version,step_order);
  end if;
end $$;
alter table public.mission_steps drop constraint if exists mission_steps_status_check;
alter table public.mission_steps add constraint mission_steps_status_check check(status in (
  'pending','ready','awaiting_approval','running','completed','blocked','failed','skipped','cancelled'));
alter table public.agents
  add column if not exists key text,
  add column if not exists preferred_model_slug text,
  add column if not exists permissions_json jsonb not null default '{}'::jsonb,
  add column if not exists is_active boolean not null default true;
update public.agents set key=slug where key is null;
update public.agents set preferred_model_slug=model_preference
where preferred_model_slug is null and model_preference is not null;
update public.agents set is_active=(status='active');
alter table public.agents alter column key set not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='agents_user_id_key_key'
    and conrelid='public.agents'::regclass) then
    alter table public.agents add constraint agents_user_id_key_key unique(user_id,key);
  end if;
end $$;
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists company text,
  add column if not exists locale text not null default 'de',
  add column if not exists timezone text not null default 'Europe/Berlin';
update public.profiles set display_name=full_name
where display_name is null and full_name is not null;
create index if not exists idx_mission_steps_user on public.mission_steps(user_id);
create index if not exists idx_mission_steps_mission_plan_order
  on public.mission_steps(mission_id,plan_version,step_order);
commit;
