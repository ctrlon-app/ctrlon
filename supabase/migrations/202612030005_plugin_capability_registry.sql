-- CTRLON Plugin & Capability Registry
-- Additive foundation. Does not execute plugins or store provider secrets.

create table if not exists public.plugin_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plugin_key text not null check (plugin_key ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  display_name text not null check (char_length(display_name) between 1 and 120),
  transport text not null check (transport in ('native','rest','webhook','mcp')),
  status text not null default 'pending_setup'
    check (status in ('pending_setup','connected','disabled')),
  granted_capabilities text[] not null default '{}',
  require_approval boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plugin_key)
);

create index if not exists plugin_integrations_user_status_idx
  on public.plugin_integrations(user_id, status, created_at desc);

create table if not exists public.plugin_execution_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plugin_integration_id uuid not null references public.plugin_integrations(id) on delete cascade,
  mission_id uuid references public.missions(id) on delete set null,
  capability_key text not null check (char_length(capability_key) between 1 and 120),
  status text not null check (status in ('blocked','started','completed','failed')),
  input_summary text not null default '',
  output_summary text not null default '',
  error_code text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists plugin_execution_logs_user_created_idx
  on public.plugin_execution_logs(user_id, created_at desc);
create index if not exists plugin_execution_logs_mission_idx
  on public.plugin_execution_logs(mission_id, created_at asc);

alter table public.plugin_integrations enable row level security;
alter table public.plugin_execution_logs enable row level security;

drop policy if exists "Users manage their plugin integrations" on public.plugin_integrations;
create policy "Users manage their plugin integrations" on public.plugin_integrations
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users read their plugin execution logs" on public.plugin_execution_logs;
create policy "Users read their plugin execution logs" on public.plugin_execution_logs
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users append their plugin execution logs" on public.plugin_execution_logs;
create policy "Users append their plugin execution logs" on public.plugin_execution_logs
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.plugin_integrations p
      where p.id = plugin_execution_logs.plugin_integration_id
        and p.user_id = (select auth.uid())
    )
    and (
      mission_id is null
      or exists (
        select 1 from public.missions m
        where m.id = plugin_execution_logs.mission_id
          and m.user_id = (select auth.uid())
      )
    )
  );

grant select, insert, update, delete on public.plugin_integrations to authenticated;
grant select, insert on public.plugin_execution_logs to authenticated;

drop trigger if exists plugin_integrations_set_updated_at on public.plugin_integrations;
create trigger plugin_integrations_set_updated_at before update on public.plugin_integrations
  for each row execute procedure private.set_updated_at();
