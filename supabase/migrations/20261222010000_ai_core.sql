-- CTRLON.APP - AI Core, Agenten, Wissen, Runs, Kosten, Profile & Organisationen
-- Datum: 2026-12-22
--
-- Nicht destruktiv. Wird NICHT automatisch angewendet; Anwendung in Supabase
-- erfordert eine gesonderte Freigabe.
--
-- Sicherheitsprinzipien:
--   * RLS auf allen Tabellen, Mandantentrennung über user_id = auth.uid().
--   * Schreibzugriffe auf Logs/Kosten/Runs erfolgen serverseitig (service_role).
--   * provider_connections speichert niemals Secrets, nur den Namen der Env-Variable.
--   * run_logs und usage_costs sind für authenticated nur lesbar (append-only).

begin;

create or replace function public.ctrlon_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1) profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 120),
  company text check (company is null or char_length(company) <= 160),
  locale text not null default 'de' check (char_length(locale) between 2 and 10),
  timezone text not null default 'Europe/Berlin' check (char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 2) organizations & organization_members (mandantenfähige Basis)
-- ---------------------------------------------------------------------------
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 160),
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_organizations_owner on public.organizations (owner_id);

drop trigger if exists trg_organizations_updated_at on public.organizations;
create trigger trg_organizations_updated_at
  before update on public.organizations
  for each row execute function public.ctrlon_set_updated_at();

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index if not exists idx_organization_members_user on public.organization_members (user_id);

-- Security-definer-Helfer vermeidet RLS-Rekursion zwischen organizations und members.
create or replace function public.ctrlon_is_org_member(org_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.ctrlon_is_org_admin(org_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  );
$$;

-- ---------------------------------------------------------------------------
-- 3) agents (nutzerspezifische Agenten; Built-ins kommen aus dem Code)
-- ---------------------------------------------------------------------------
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  name text not null check (char_length(trim(name)) between 1 and 160),
  role text not null default 'custom' check (char_length(role) between 1 and 80),
  description text not null default '' check (char_length(description) <= 2000),
  system_prompt text not null check (char_length(system_prompt) between 1 and 8000),
  capabilities text[] not null default '{}',
  preferred_model_slug text,
  permissions_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, key)
);

create index if not exists idx_agents_user on public.agents (user_id, is_active);

drop trigger if exists trg_agents_updated_at on public.agents;
create trigger trg_agents_updated_at
  before update on public.agents
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 4) provider_connections (BYOK; nur Env-Variablennamen, niemals Secrets)
-- ---------------------------------------------------------------------------
create table if not exists public.provider_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider_key text not null check (provider_key ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  display_name text not null check (char_length(trim(display_name)) between 1 and 160),
  base_url text not null check (base_url ~ '^https://'),
  -- Nur reservierte BYOK-Env-Namen; verhindert das Auslesen beliebiger Server-Secrets.
  api_key_env text not null check (api_key_env ~ '^CTRLON_BYOK_[A-Z0-9_]{1,72}$'),
  models text[] not null default '{}',
  is_enabled boolean not null default true,
  billing_mode text not null default 'byok' check (billing_mode in ('free', 'byok', 'paid')),
  privacy_tier text not null default 'standard' check (privacy_tier in ('eu_strict', 'zero_retention', 'standard')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider_key)
);

create index if not exists idx_provider_connections_user on public.provider_connections (user_id);

drop trigger if exists trg_provider_connections_updated_at on public.provider_connections;
create trigger trg_provider_connections_updated_at
  before update on public.provider_connections
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 5) mission_runs
-- ---------------------------------------------------------------------------
create table if not exists public.mission_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  plan_version integer not null default 1 check (plan_version >= 1),
  status text not null default 'running' check (
    status in ('running', 'completed', 'failed', 'cancelled', 'awaiting_approval')
  ),
  summary_json jsonb not null default '{}'::jsonb,
  error_json jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_mission_runs_mission on public.mission_runs (mission_id, created_at desc);
create index if not exists idx_mission_runs_user on public.mission_runs (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6) run_logs (append-only; Schreiben nur serverseitig)
-- ---------------------------------------------------------------------------
create table if not exists public.run_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid references public.missions (id) on delete set null,
  run_id uuid references public.mission_runs (id) on delete set null,
  step_id uuid references public.mission_steps (id) on delete set null,
  agent_key text,
  level text not null default 'info' check (level in ('info', 'warn', 'error')),
  event_type text not null check (char_length(event_type) between 1 and 120),
  message text not null check (char_length(message) between 1 and 2000),
  data_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_run_logs_mission on public.run_logs (mission_id, created_at asc);
create index if not exists idx_run_logs_user on public.run_logs (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 7) usage_costs (Kosten-/Nutzungsverwaltung; Schreiben nur serverseitig)
-- ---------------------------------------------------------------------------
create table if not exists public.usage_costs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid references public.missions (id) on delete set null,
  step_id uuid references public.mission_steps (id) on delete set null,
  run_id uuid references public.mission_runs (id) on delete set null,
  provider text not null check (char_length(provider) between 1 and 80),
  model_slug text not null check (char_length(model_slug) between 1 and 200),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_eur numeric(12, 6) not null default 0 check (cost_eur >= 0),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  status text not null default 'success' check (status in ('success', 'error')),
  error_code text,
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_costs_user on public.usage_costs (user_id, created_at desc);
create index if not exists idx_usage_costs_mission on public.usage_costs (mission_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 8) knowledge_items (Mission Memory & Knowledge)
-- ---------------------------------------------------------------------------
create table if not exists public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null default 'note' check (kind in ('document', 'note', 'source', 'memory')),
  title text not null check (char_length(trim(title)) between 1 and 240),
  content text not null check (char_length(content) between 1 and 100000),
  source_url text check (source_url is null or char_length(source_url) <= 1000),
  tags text[] not null default '{}',
  mission_id uuid references public.missions (id) on delete set null,
  metadata_json jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_items_user on public.knowledge_items (user_id, is_active, updated_at desc);
create index if not exists idx_knowledge_items_mission on public.knowledge_items (mission_id);

drop trigger if exists trg_knowledge_items_updated_at on public.knowledge_items;
create trigger trg_knowledge_items_updated_at
  before update on public.knowledge_items
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS & Least-Privilege-Rechte
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.agents enable row level security;
alter table public.provider_connections enable row level security;
alter table public.mission_runs enable row level security;
alter table public.run_logs enable row level security;
alter table public.usage_costs enable row level security;
alter table public.knowledge_items enable row level security;

revoke all on table
  public.profiles,
  public.organizations,
  public.organization_members,
  public.agents,
  public.provider_connections,
  public.mission_runs,
  public.run_logs,
  public.usage_costs,
  public.knowledge_items
from public, anon, authenticated;

-- Gezielte Grants für authenticated
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.organizations to authenticated;
grant select, insert, update, delete on table public.organization_members to authenticated;
grant select, insert, update, delete on table public.agents to authenticated;
grant select, insert, update, delete on table public.provider_connections to authenticated;
grant select, insert on table public.mission_runs to authenticated;
grant select on table public.run_logs to authenticated;
grant select on table public.usage_costs to authenticated;
grant select, insert, update, delete on table public.knowledge_items to authenticated;

-- service_role: volle Rechte außer append-only-Tabellen
grant select, insert, update, delete on table
  public.profiles,
  public.organizations,
  public.organization_members,
  public.agents,
  public.provider_connections,
  public.mission_runs,
  public.knowledge_items
to service_role;

grant select, insert on table public.run_logs to service_role;
grant select, insert on table public.usage_costs to service_role;

grant execute on function public.ctrlon_is_org_member(uuid) to authenticated, service_role;
grant execute on function public.ctrlon_is_org_admin(uuid) to authenticated, service_role;
revoke execute on function public.ctrlon_is_org_member(uuid) from public, anon;
revoke execute on function public.ctrlon_is_org_admin(uuid) from public, anon;

-- Höchstens eine offene Freigabe pro Schritt (verhindert doppelte Pending-Einträge).
create unique index if not exists idx_approvals_one_pending_per_step
  on public.approvals (mission_id, step_id)
  where status = 'pending' and step_id is not null;

-- Policies: profiles
drop policy if exists profiles_owner_all on public.profiles;
create policy profiles_owner_all on public.profiles
  for all to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Policies: organizations
drop policy if exists organizations_select_member on public.organizations;
create policy organizations_select_member on public.organizations
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or public.ctrlon_is_org_member(id)
  );

drop policy if exists organizations_insert_owner on public.organizations;
create policy organizations_insert_owner on public.organizations
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists organizations_update_owner on public.organizations;
create policy organizations_update_owner on public.organizations
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists organizations_delete_owner on public.organizations;
create policy organizations_delete_owner on public.organizations
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Policies: organization_members
drop policy if exists organization_members_select_member on public.organization_members;
create policy organization_members_select_member on public.organization_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.ctrlon_is_org_member(organization_id)
  );

drop policy if exists organization_members_insert_admin on public.organization_members;
create policy organization_members_insert_admin on public.organization_members
  for insert to authenticated
  with check (
    public.ctrlon_is_org_admin(organization_id)
    or exists (
      select 1 from public.organizations o
      where o.id = organization_id and o.owner_id = (select auth.uid())
    )
  );

drop policy if exists organization_members_update_admin on public.organization_members;
create policy organization_members_update_admin on public.organization_members
  for update to authenticated
  using (
    (public.ctrlon_is_org_admin(organization_id) and role <> 'owner')
    or exists (
      select 1 from public.organizations o
      where o.id = organization_id and o.owner_id = (select auth.uid())
    )
  )
  with check (
    (public.ctrlon_is_org_admin(organization_id) and role in ('admin', 'member'))
    or exists (
      select 1 from public.organizations o
      where o.id = organization_id and o.owner_id = (select auth.uid())
    )
  );

drop policy if exists organization_members_delete_admin on public.organization_members;
create policy organization_members_delete_admin on public.organization_members
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or public.ctrlon_is_org_admin(organization_id)
    or exists (
      select 1 from public.organizations o
      where o.id = organization_id and o.owner_id = (select auth.uid())
    )
  );

-- Policies: agents
drop policy if exists agents_owner_all on public.agents;
create policy agents_owner_all on public.agents
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: provider_connections
drop policy if exists provider_connections_owner_all on public.provider_connections;
create policy provider_connections_owner_all on public.provider_connections
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: mission_runs
drop policy if exists mission_runs_owner_all on public.mission_runs;
create policy mission_runs_owner_all on public.mission_runs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: run_logs (nur lesen für Owner; Schreiben serverseitig)
drop policy if exists run_logs_owner_select on public.run_logs;
create policy run_logs_owner_select on public.run_logs
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Policies: usage_costs (nur lesen für Owner; Schreiben serverseitig)
drop policy if exists usage_costs_owner_select on public.usage_costs;
create policy usage_costs_owner_select on public.usage_costs
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Policies: knowledge_items
drop policy if exists knowledge_items_owner_all on public.knowledge_items;
create policy knowledge_items_owner_all on public.knowledge_items
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;

-- Verifikation (nach manueller Anwendung):
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public'
--   and tablename in (
--     'profiles','organizations','organization_members','agents',
--     'provider_connections','mission_runs','run_logs','usage_costs','knowledge_items'
--   )
-- order by tablename;
-- Erwartung: rowsecurity = true für alle 9 Tabellen.
