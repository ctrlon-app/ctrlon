-- Preserve the legacy position column while supporting versioned mission plans.
begin;
alter table public.mission_steps
  drop constraint if exists mission_steps_mission_id_position_key;
do $$ begin
  if not exists(select 1 from pg_constraint
    where conname='mission_steps_mission_plan_position_key'
      and conrelid='public.mission_steps'::regclass) then
    alter table public.mission_steps
      add constraint mission_steps_mission_plan_position_key
      unique(mission_id,plan_version,position);
  end if;
end $$;
create or replace function public.ctrlon_set_legacy_step_position()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if new.position is null then
    new.position:=greatest(coalesce(new.step_order,1)-1,0);
  end if;
  return new;
end; $$;
drop trigger if exists trg_mission_steps_legacy_position on public.mission_steps;
create trigger trg_mission_steps_legacy_position
before insert on public.mission_steps
for each row execute function public.ctrlon_set_legacy_step_position();
commit;
