drop policy if exists "Users manage their mission steps" on public.mission_steps;
create policy "Users manage their mission steps" on public.mission_steps
for all to authenticated
using (
  exists (
    select 1 from public.missions m
    where m.id = mission_steps.mission_id and m.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.missions m
    where m.id = mission_steps.mission_id and m.user_id = (select auth.uid())
  )
  and (
    assigned_agent_id is null
    or exists (
      select 1 from public.agents a
      where a.id = mission_steps.assigned_agent_id
        and a.user_id = (select auth.uid())
    )
  )
);