-- CTRLON.APP - MVP v1: Mission Engine, Capabilities, Policies, Approvals, Memory & Audit
-- Datum: 2026-12-21
--
-- Ziel:
--   * 9 logisch getrennte Tabellen mit verpflichtender Row-Level Security (RLS).
--   * Strikte Mandantentrennung über (select auth.uid()) = user_id.
--   * audit_events ist append-only (kein UPDATE/DELETE für anon/authenticated).
--   * approvals-Entscheidungen werden serverseitig (service_role) geschrieben,
--     damit kein Client kritische Aktionen selbst freigeben kann.
--   * capabilities & capability_evidence sind für authenticated nur lesbar.
--
-- Nicht destruktiv:
--   * Keine DROP TABLE / DELETE / TRUNCATE auf Bestandsdaten.
--   * Migration erst wirksam, nachdem sie manuell in Supabase angewendet UND verifiziert wurde.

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
-- 1) missions
-- ---------------------------------------------------------------------------
create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal text not null check (char_length(trim(goal)) between 3 and 4000),
  task_type text not null default 'general' check (char_length(task_type) between 1 and 80),
  status text not null default 'draft' check (
    status in (
      'draft',
      'planning',
      'awaiting_confirmation',
      'running',
      'awaiting_approval',
      'paused',
      'completed',
      'failed',
      'cancelled'
    )
  ),
  cost_mode text not null default 'free_only' check (
    cost_mode in ('free_only', 'byok_only', 'user_approved_paid')
  ),
  context_json jsonb not null default '{}'::jsonb,
  active_plan_version integer not null default 1 check (active_plan_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_missions_user_status on public.missions (user_id, status, created_at desc);

drop trigger if exists trg_missions_updated_at on public.missions;
create trigger trg_missions_updated_at
  before update on public.missions
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 2) capabilities (Modelle & Built-in Tools; keine offenen Fremd-Plugins in v1)
-- ---------------------------------------------------------------------------
create table if not exists public.capabilities (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('model', 'builtin_tool')),
  provider text not null check (char_length(provider) between 1 and 80),
  slug text not null unique check (char_length(slug) between 1 and 200),
  display_name text not null check (char_length(display_name) between 1 and 160),
  supports_json jsonb not null default '{}'::jsonb,
  context_length integer check (context_length is null or context_length > 0),
  cost_input_per_1m numeric(12, 6) not null default 0 check (cost_input_per_1m >= 0),
  cost_output_per_1m numeric(12, 6) not null default 0 check (cost_output_per_1m >= 0),
  privacy_tier text not null default 'standard' check (
    privacy_tier in ('eu_strict', 'zero_retention', 'standard')
  ),
  is_available boolean not null default true,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_capabilities_kind_available on public.capabilities (kind, is_available);

drop trigger if exists trg_capabilities_updated_at on public.capabilities;
create trigger trg_capabilities_updated_at
  before update on public.capabilities
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 3) capability_evidence (Messwerte pro Capability & Aufgabentyp)
-- ---------------------------------------------------------------------------
create table if not exists public.capability_evidence (
  id uuid primary key default gen_random_uuid(),
  capability_id uuid not null references public.capabilities (id) on delete cascade,
  task_type text not null check (char_length(task_type) between 1 and 80),
  source text not null check (source in ('doc', 'test', 'verified_run')),
  verified_runs integer not null default 0 check (verified_runs >= 0),
  quality_score numeric(5, 4) check (quality_score is null or (quality_score >= 0 and quality_score <= 1)),
  reliability_score numeric(5, 4) check (reliability_score is null or (reliability_score >= 0 and reliability_score <= 1)),
  avg_latency_ms integer check (avg_latency_ms is null or avg_latency_ms >= 0),
  avg_cost_eur numeric(12, 6) check (avg_cost_eur is null or avg_cost_eur >= 0),
  updated_at timestamptz not null default now(),
  unique (capability_id, task_type, source)
);

create index if not exists idx_capability_evidence_lookup
  on public.capability_evidence (capability_id, task_type);

drop trigger if exists trg_capability_evidence_updated_at on public.capability_evidence;
create trigger trg_capability_evidence_updated_at
  before update on public.capability_evidence
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 4) mission_steps
-- ---------------------------------------------------------------------------
create table if not exists public.mission_steps (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_version integer not null default 1 check (plan_version >= 1),
  step_order integer not null check (step_order >= 1),
  title text not null check (char_length(title) between 1 and 240),
  action_type text not null default 'analyze' check (
    action_type in (
      'analyze',
      'plan',
      'select_model',
      'read_document',
      'generate_result',
      'web_search',
      'modify_data',
      'send_email',
      'paid_service',
      'enable_integration'
    )
  ),
  risk_level text not null default 'low' check (risk_level in ('low', 'medium', 'high')),
  status text not null default 'pending' check (
    status in ('pending', 'awaiting_approval', 'running', 'completed', 'failed', 'skipped', 'cancelled')
  ),
  capability_id uuid references public.capabilities (id) on delete set null,
  model_slug text,
  input_json jsonb not null default '{}'::jsonb,
  output_json jsonb,
  error_json jsonb,
  attempt_count integer not null default 0 check (attempt_count >= 0 and attempt_count <= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (mission_id, plan_version, step_order)
);

create index if not exists idx_mission_steps_mission on public.mission_steps (mission_id, plan_version, step_order);
create index if not exists idx_mission_steps_user on public.mission_steps (user_id);

drop trigger if exists trg_mission_steps_updated_at on public.mission_steps;
create trigger trg_mission_steps_updated_at
  before update on public.mission_steps
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 5) policies (Nutzerregeln für Datenschutz, Kosten, Freigaben & Quellen)
-- ---------------------------------------------------------------------------
create table if not exists public.policies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  rule_type text not null check (rule_type in ('privacy', 'cost', 'approval', 'source')),
  name text not null check (char_length(name) between 1 and 160),
  config_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_policies_user_active on public.policies (user_id, is_active);

drop trigger if exists trg_policies_updated_at on public.policies;
create trigger trg_policies_updated_at
  before update on public.policies
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 6) approvals (Entscheidung ausschließlich serverseitig via service_role)
-- ---------------------------------------------------------------------------
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  step_id uuid references public.mission_steps (id) on delete cascade,
  action_type text not null,
  risk_level text not null check (risk_level in ('low', 'medium', 'high')),
  reason text not null check (char_length(reason) between 1 and 1000),
  estimated_cost_eur numeric(12, 6) not null default 0 check (estimated_cost_eur >= 0),
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'denied', 'expired')
  ),
  decided_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_approvals_user_status on public.approvals (user_id, status, created_at desc);
create index if not exists idx_approvals_mission on public.approvals (mission_id);

-- ---------------------------------------------------------------------------
-- 7) mission_evaluations
-- ---------------------------------------------------------------------------
create table if not exists public.mission_evaluations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  passed_checks boolean not null default false,
  criteria_json jsonb not null default '{}'::jsonb,
  user_rating smallint check (user_rating is null or (user_rating between 1 and 5)),
  correction_notes text check (correction_notes is null or char_length(correction_notes) <= 4000),
  created_at timestamptz not null default now()
);

create index if not exists idx_mission_evaluations_mission on public.mission_evaluations (mission_id);
create index if not exists idx_mission_evaluations_user on public.mission_evaluations (user_id);

-- ---------------------------------------------------------------------------
-- 8) mission_memory (versioniert & korrigierbar; keine ungeprüfte Einzelregel)
-- ---------------------------------------------------------------------------
create table if not exists public.mission_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_type text not null check (char_length(task_type) between 1 and 80),
  title text not null check (char_length(title) between 1 and 200),
  version integer not null default 1 check (version >= 1),
  plan_template_json jsonb not null default '{}'::jsonb,
  preferences_json jsonb not null default '{}'::jsonb,
  confidence numeric(5, 4) not null default 0 check (confidence >= 0 and confidence <= 1),
  source_mission_ids uuid[] not null default '{}',
  is_active boolean not null default true,
  superseded_by uuid references public.mission_memory (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mission_memory_user_task on public.mission_memory (user_id, task_type, is_active);

drop trigger if exists trg_mission_memory_updated_at on public.mission_memory;
create trigger trg_mission_memory_updated_at
  before update on public.mission_memory
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 9) audit_events (strikt append-only; niemals Secrets in payload_json speichern)
-- ---------------------------------------------------------------------------
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid references public.missions (id) on delete set null,
  step_id uuid references public.mission_steps (id) on delete set null,
  actor text not null check (actor in ('user', 'system', 'optimizer', 'policy')),
  event_type text not null check (char_length(event_type) between 1 and 120),
  payload_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_events_user_created on public.audit_events (user_id, created_at desc);
create index if not exists idx_audit_events_mission on public.audit_events (mission_id, created_at asc);

-- ---------------------------------------------------------------------------
-- RLS & Least-Privilege-Rechte
-- ---------------------------------------------------------------------------
alter table public.missions enable row level security;
alter table public.capabilities enable row level security;
alter table public.capability_evidence enable row level security;
alter table public.mission_steps enable row level security;
alter table public.policies enable row level security;
alter table public.approvals enable row level security;
alter table public.mission_evaluations enable row level security;
alter table public.mission_memory enable row level security;
alter table public.audit_events enable row level security;

-- Alle Standardrechte entziehen
revoke all on table
  public.missions,
  public.capabilities,
  public.capability_evidence,
  public.mission_steps,
  public.policies,
  public.approvals,
  public.mission_evaluations,
  public.mission_memory,
  public.audit_events
from public, anon, authenticated;

-- Gezielte Grants für authenticated (durch RLS weiter eingeschränkt)
grant select, insert, update, delete on table public.missions to authenticated;
grant select, insert, update, delete on table public.mission_steps to authenticated;
grant select, insert, update, delete on table public.policies to authenticated;
grant select, insert, update, delete on table public.mission_evaluations to authenticated;
grant select, insert, update, delete on table public.mission_memory to authenticated;
grant select on table public.approvals to authenticated;
grant select on table public.capabilities to authenticated;
grant select on table public.capability_evidence to authenticated;
grant select on table public.audit_events to authenticated;

-- Serverseitige Rolle (BYPASSRLS)
grant select, insert, update, delete on table
  public.missions,
  public.capabilities,
  public.capability_evidence,
  public.mission_steps,
  public.policies,
  public.approvals,
  public.mission_evaluations,
  public.mission_memory
to service_role;

-- audit_events ist auch für service_role append-only (kein UPDATE/DELETE Grant)
grant select, insert on table public.audit_events to service_role;

-- Policies: missions
drop policy if exists missions_owner_all on public.missions;
create policy missions_owner_all on public.missions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: mission_steps
drop policy if exists mission_steps_owner_all on public.mission_steps;
create policy mission_steps_owner_all on public.mission_steps
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: policies
drop policy if exists policies_owner_all on public.policies;
create policy policies_owner_all on public.policies
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: mission_evaluations
drop policy if exists mission_evaluations_owner_all on public.mission_evaluations;
create policy mission_evaluations_owner_all on public.mission_evaluations
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: mission_memory
drop policy if exists mission_memory_owner_all on public.mission_memory;
create policy mission_memory_owner_all on public.mission_memory
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Policies: approvals (Owner darf nur lesen; Freigaben erfolgen serverseitig)
drop policy if exists approvals_owner_select on public.approvals;
create policy approvals_owner_select on public.approvals
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Policies: capabilities & capability_evidence (Lesen für angemeldete Nutzer)
drop policy if exists capabilities_authenticated_select on public.capabilities;
create policy capabilities_authenticated_select on public.capabilities
  for select to authenticated
  using (true);

drop policy if exists capability_evidence_authenticated_select on public.capability_evidence;
create policy capability_evidence_authenticated_select on public.capability_evidence
  for select to authenticated
  using (true);

-- Policies: audit_events (Owner darf nur lesen; Append nur serverseitig)
drop policy if exists audit_events_owner_select on public.audit_events;
create policy audit_events_owner_select on public.audit_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

commit;

-- ---------------------------------------------------------------------------
-- Verifikation (nach manuellem Anwenden in Supabase ausführen)
-- ---------------------------------------------------------------------------
-- select tablename, rowsecurity
-- from pg_tables
-- where schemaname = 'public'
--   and tablename in (
--     'missions','capabilities','capability_evidence','mission_steps',
--     'policies','approvals','mission_evaluations','mission_memory','audit_events'
--   )
-- order by tablename;
-- Erwartung: rowsecurity = true für alle 9 Tabellen.
--
-- select
--   has_table_privilege('authenticated', 'public.audit_events', 'update') as auth_upd,
--   has_table_privilege('authenticated', 'public.audit_events', 'delete') as auth_del,
--   has_table_privilege('service_role',  'public.audit_events', 'update') as svc_upd,
--   has_table_privilege('service_role',  'public.audit_events', 'delete') as svc_del,
--   has_table_privilege('authenticated', 'public.approvals',    'update') as auth_approve;
-- Erwartung: false, false, false, false, false
