create index if not exists workflow_runs_workflow_id_idx on public.workflow_runs(workflow_id);
create index if not exists mission_events_user_id_idx on public.mission_events(user_id);
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'mission_steps_assigned_agent_id_fkey'
  ) then
    alter table public.mission_steps
      add constraint mission_steps_assigned_agent_id_fkey
      foreign key (assigned_agent_id) references public.agents(id) on delete set null;
  end if;
end $$;