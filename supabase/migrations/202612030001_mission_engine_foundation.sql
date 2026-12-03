-- CTRLON Mission Engine foundation
-- Additive schema: existing waitlist and auth tables remain unchanged.

create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  goal text not null check (char_length(goal) between 1 and 12000),
  status text not null default 'draft'
    check (status in ('draft','planning','ready','running','paused','completed','partial','failed','cancelled')),
  autonomy_level text not null default 'supervised'
    check (autonomy_level in ('manual','supervised','autonomous')),
  input_context jsonb not null default '{}'::jsonb,
  result jsonb,
  verification jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists missions_user_updated_idx
  on public.missions(user_id, updated_at desc);

create table if not exists public.mission_steps (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  position integer not null check (position >= 0),
  title text not null check (char_length(title) between 1 and 180),
  description text not null default '',
  status text not null default 'pending'
    check (status in ('pending','ready','running','completed','blocked','failed','skipped')),
  assigned_agent_id uuid,
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  verification jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (mission_id, position)
);

create index if not exists mission_steps_mission_position_idx
  on public.mission_steps(mission_id, position);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  slug text not null,
  role text not null check (role in ('planner','researcher','executor','reviewer','coordinator','custom')),
  description text not null default '',
  system_prompt text not null default '',
  capabilities text[] not null default '{}',
  model_preference text,
  status text not null default 'active' check (status in ('active','disabled')),
  is_system boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create table if not exists public.workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 140),
  description text not null default '',
  status text not null default 'draft' check (status in ('draft','active','disabled')),
  definition jsonb not null default '{"version":1,"steps":[]}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workflows_user_updated_idx
  on public.workflows(user_id, updated_at desc);

create table if not exists public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','running','completed','partial','failed','cancelled')),
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  error jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists workflow_runs_user_created_idx
  on public.workflow_runs(user_id, created_at desc);

create table if not exists public.mission_events (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 80),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists mission_events_mission_created_idx
  on public.mission_events(mission_id, created_at asc);

alter table public.missions enable row level security;
alter table public.mission_steps enable row level security;
alter table public.agents enable row level security;
alter table public.workflows enable row level security;
alter table public.workflow_runs enable row level security;
alter table public.mission_events enable row level security;

drop policy if exists "Users manage their missions" on public.missions;
create policy "Users manage their missions" on public.missions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their mission steps" on public.mission_steps;
create policy "Users manage their mission steps" on public.mission_steps
  for all to authenticated
  using (exists (
    select 1 from public.missions m
    where m.id = mission_steps.mission_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.missions m
    where m.id = mission_steps.mission_id and m.user_id = (select auth.uid())
  ));

drop policy if exists "Users manage their agents" on public.agents;
create policy "Users manage their agents" on public.agents
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their workflows" on public.workflows;
create policy "Users manage their workflows" on public.workflows
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their workflow runs" on public.workflow_runs;
create policy "Users manage their workflow runs" on public.workflow_runs
  for all to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.workflows w
      where w.id = workflow_runs.workflow_id and w.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.workflows w
      where w.id = workflow_runs.workflow_id and w.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users read their mission events" on public.mission_events;
create policy "Users read their mission events" on public.mission_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users append their mission events" on public.mission_events;
create policy "Users append their mission events" on public.mission_events
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.missions m
      where m.id = mission_events.mission_id and m.user_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.missions to authenticated;
grant select, insert, update, delete on public.mission_steps to authenticated;
grant select, insert, update, delete on public.agents to authenticated;
grant select, insert, update, delete on public.workflows to authenticated;
grant select, insert, update, delete on public.workflow_runs to authenticated;
grant select, insert on public.mission_events to authenticated;

drop trigger if exists missions_set_updated_at on public.missions;
create trigger missions_set_updated_at before update on public.missions
  for each row execute procedure private.set_updated_at();

drop trigger if exists agents_set_updated_at on public.agents;
create trigger agents_set_updated_at before update on public.agents
  for each row execute procedure private.set_updated_at();

drop trigger if exists workflows_set_updated_at on public.workflows;
create trigger workflows_set_updated_at before update on public.workflows
  for each row execute procedure private.set_updated_at();
