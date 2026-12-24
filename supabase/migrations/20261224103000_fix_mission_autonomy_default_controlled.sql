-- The current mission engine accepts controlled, assisted and extended.
-- The legacy production table had an incompatible default ("supervised").
-- New missions must default to the conservative supported level.
begin;
alter table public.missions
  alter column autonomy_level set default 'controlled';
commit;
