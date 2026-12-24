begin;
drop policy if exists mission_steps_owner_all on public.mission_steps;
drop policy if exists "Users manage their agents" on public.agents;
drop policy if exists "Users manage their missions" on public.missions;
drop policy if exists profiles_owner_all on public.profiles;
drop index if exists public.idx_mission_steps_mission_plan_order;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='mission_steps_capability_id_fkey'
    and conrelid='public.mission_steps'::regclass) then
    alter table public.mission_steps add constraint mission_steps_capability_id_fkey
      foreign key(capability_id) references public.capabilities(id) on delete set null;
  end if;
end $$;
create or replace function public.ctrlon_set_updated_at()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at=now(); return new; end; $$;
create or replace function public.ctrlon_bump_agent_version()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.version:=coalesce(old.version,1)+1; return new; end; $$;
commit;
