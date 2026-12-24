-- Ensure every mission creation path remains compatible with the legacy NOT NULL title.
-- The canonical user instruction remains in goal; title is only a display field.
begin;
create or replace function public.ctrlon_fill_mission_title()
returns trigger language plpgsql
set search_path=public,pg_temp as $$
begin
  if new.title is null or btrim(new.title)='' then
    new.title:=left(regexp_replace(btrim(coalesce(new.goal,'Neue Mission')), '\s+', ' ', 'g'),180);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_ctrlon_fill_mission_title on public.missions;
create trigger trg_ctrlon_fill_mission_title
before insert or update of goal,title on public.missions
for each row execute function public.ctrlon_fill_mission_title();
commit;
