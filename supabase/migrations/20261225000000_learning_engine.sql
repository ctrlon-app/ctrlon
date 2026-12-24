-- CTRLON.APP - Learning Engine: Outcome Ledger, Strategien, Erkenntnisse,
-- Experimente und kontrollierte Strategie-Kandidaten
-- Datum: 2026-12-25
--
-- Nicht destruktiv und idempotent. Wird NICHT automatisch auf eine produktive
-- Datenbank angewendet; produktive Anwendung erfordert eine gesonderte Freigabe.
--
-- Sicherheitsprinzipien:
--   * RLS ist auf allen Tabellen aktiv; Mandantentrennung über user_id = auth.uid().
--   * Schreibzugriffe erfolgen ausschließlich serverseitig (service_role).
--   * Outcome Ledger und Strategie-Historie sind append-only:
--     authenticated darf nur lesen, nicht einfügen/ändern/löschen.
--   * Löschung erfolgt ausschließlich kaskadierend über auth.users oder missions
--     (Kontolöschung / Missionslöschung).
--   * Keine Secrets in Lerndaten: die Anwendung redigiert Inhalte vor dem Schreiben.
--   * Synthetische Benchmark-Ergebnisse leben ausschließlich in
--     learning_experiments (origin = 'synthetic_benchmark') und werden nicht in
--     den produktiven Outcome-Kennzahlen (learning_outcomes) gespeichert.

begin;

-- ---------------------------------------------------------------------------
-- 1) Strategie-Registry
-- ---------------------------------------------------------------------------
create table if not exists public.learning_strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  strategy_key text not null check (char_length(strategy_key) between 8 and 120),
  structure_key text not null check (char_length(structure_key) between 8 and 120),
  label text not null check (char_length(label) between 1 and 200),
  task_class text not null check (char_length(task_class) between 1 and 80),
  complexity text not null check (complexity in ('low', 'medium', 'high')),
  intent text not null default 'general' check (char_length(intent) between 1 and 40),
  variant text not null default 'custom' check (
    variant in ('fast', 'balanced', 'thorough', 'parallel', 'custom')
  ),
  definition_json jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, strategy_key)
);

create index if not exists idx_learning_strategies_user_group
  on public.learning_strategies (user_id, task_class, complexity, intent);

drop trigger if exists trg_learning_strategies_updated_at on public.learning_strategies;
create trigger trg_learning_strategies_updated_at
  before update on public.learning_strategies
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 2) Experimente (offline, deterministisch, keine externen Aktionen)
-- ---------------------------------------------------------------------------
create table if not exists public.learning_experiments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 200),
  kind text not null check (
    kind in ('offline_comparison', 'historical_replay', 'shadow_evaluation', 'synthetic_benchmark')
  ),
  status text not null default 'completed' check (
    status in ('completed', 'insufficient_data', 'failed')
  ),
  task_class text not null check (char_length(task_class) between 1 and 80),
  complexity text not null check (complexity in ('low', 'medium', 'high')),
  intent text not null default 'general' check (char_length(intent) between 1 and 40),
  origin text not null default 'synthetic_benchmark' check (
    origin in ('synthetic_benchmark', 'historical_outcomes')
  ),
  evidence_level text not null default 'simulated' check (
    evidence_level in ('measured', 'simulated', 'estimated')
  ),
  baseline_variant text not null default 'balanced' check (
    baseline_variant in ('fast', 'balanced', 'thorough', 'parallel')
  ),
  candidate_variant text not null check (
    candidate_variant in ('fast', 'balanced', 'thorough', 'parallel')
  ),
  baseline_strategy_key text not null,
  candidate_strategy_key text not null,
  baseline_label text not null default '',
  candidate_label text not null default '',
  case_count integer not null default 0 check (case_count >= 0),
  baseline_score numeric(6, 4) check (baseline_score is null or (baseline_score >= 0 and baseline_score <= 1)),
  candidate_score numeric(6, 4) check (candidate_score is null or (candidate_score >= 0 and candidate_score <= 1)),
  comparison_json jsonb not null default '{}'::jsonb,
  config_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_learning_experiments_user
  on public.learning_experiments (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 3) Learning Memory: Erkenntnisse mit Herkunft, Evidenz und Versionierung
-- ---------------------------------------------------------------------------
create table if not exists public.learning_insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  insight_key text not null check (char_length(insight_key) between 4 and 160),
  version integer not null default 1 check (version >= 1),
  kind text not null check (
    kind in (
      'observed_fact',
      'statistical_finding',
      'hypothesis',
      'user_preference',
      'validated_recommendation'
    )
  ),
  status text not null default 'active' check (
    status in ('active', 'superseded', 'retracted', 'rolled_back')
  ),
  task_class text check (task_class is null or char_length(task_class) <= 80),
  complexity text check (complexity is null or complexity in ('low', 'medium', 'high')),
  intent text check (intent is null or char_length(intent) <= 40),
  scope text not null default 'user' check (scope in ('user')), -- kein automatischer Cross-Tenant-Transfer
  subject_key text not null default '' check (char_length(subject_key) <= 200),
  trend text not null default 'neutral' check (trend in ('positive', 'negative', 'neutral')),
  title text not null check (char_length(title) between 1 and 200),
  statement text not null check (char_length(statement) between 1 and 2000),
  origin text not null check (char_length(origin) between 1 and 120),
  evidence_json jsonb not null default '{}'::jsonb,
  evidence_level text not null default 'measured' check (
    evidence_level in ('measured', 'simulated', 'estimated', 'observed')
  ),
  data_origin text not null default 'real' check (data_origin in ('real', 'synthetic')),
  confidence numeric(5, 4) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  trust_level text not null default 'low' check (trust_level in ('low', 'medium', 'high')),
  valid_from timestamptz not null default now(),
  expires_at timestamptz,
  recheck_at timestamptz,
  contradiction_flag boolean not null default false,
  contradicts uuid references public.learning_insights (id) on delete set null,
  superseded_by uuid references public.learning_insights (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, insight_key, version)
);

create index if not exists idx_learning_insights_user_active
  on public.learning_insights (user_id, status, created_at desc);
create index if not exists idx_learning_insights_subject
  on public.learning_insights (user_id, subject_key, kind, status);

drop trigger if exists trg_learning_insights_updated_at on public.learning_insights;
create trigger trg_learning_insights_updated_at
  before update on public.learning_insights
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 4) Policy Controller: Kandidatenstrategien
-- ---------------------------------------------------------------------------
create table if not exists public.learning_candidates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_class text not null check (char_length(task_class) between 1 and 80),
  complexity text not null check (complexity in ('low', 'medium', 'high')),
  intent text not null default 'general' check (char_length(intent) between 1 and 40),
  variant text not null check (variant in ('fast', 'balanced', 'thorough', 'parallel')),
  candidate_strategy_key text not null,
  structure_key text not null,
  baseline_strategy_key text,
  label text not null check (char_length(label) between 1 and 200),
  definition_json jsonb not null default '{}'::jsonb,
  status text not null default 'recommended' check (
    status in ('candidate', 'recommended', 'approved_active', 'rejected', 'rolled_back', 'superseded')
  ),
  evidence_level text not null default 'simulated' check (
    evidence_level in ('measured', 'simulated')
  ),
  evidence_json jsonb not null default '{}'::jsonb,
  improvement_json jsonb not null default '{}'::jsonb,
  experiment_id uuid references public.learning_experiments (id) on delete set null,
  insight_id uuid references public.learning_insights (id) on delete set null,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  activated_at timestamptz,
  rolled_back_at timestamptz,
  rollback_reason text check (rollback_reason is null or char_length(rollback_reason) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_learning_candidates_user_group
  on public.learning_candidates (user_id, task_class, complexity, intent, status);
create index if not exists idx_learning_candidates_active
  on public.learning_candidates (user_id, status)
  where status = 'approved_active';

drop trigger if exists trg_learning_candidates_updated_at on public.learning_candidates;
create trigger trg_learning_candidates_updated_at
  before update on public.learning_candidates
  for each row execute function public.ctrlon_set_updated_at();

-- ---------------------------------------------------------------------------
-- 5) Outcome Ledger (append-only, revisioniert, mandantengetrennt)
-- ---------------------------------------------------------------------------
create table if not exists public.learning_outcomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  evaluation_id uuid references public.mission_evaluations (id) on delete set null,
  learning_candidate_id uuid references public.learning_candidates (id) on delete set null,
  event_key text not null check (char_length(event_key) between 8 and 240),
  revision integer not null default 1 check (revision >= 1),
  task_type text not null check (char_length(task_type) between 1 and 80),
  task_class text not null check (char_length(task_class) between 1 and 80),
  complexity text not null check (complexity in ('low', 'medium', 'high')),
  intent text not null default 'general' check (char_length(intent) between 1 and 40),
  strategy_key text not null check (char_length(strategy_key) between 8 and 120),
  structure_key text not null check (char_length(structure_key) between 8 and 120),
  strategy_variant text not null default 'custom' check (
    strategy_variant in ('fast', 'balanced', 'thorough', 'parallel', 'custom')
  ),
  goal_excerpt text check (goal_excerpt is null or char_length(goal_excerpt) <= 240),
  goal_hash text check (goal_hash is null or char_length(goal_hash) <= 80),
  plan_version integer not null default 1 check (plan_version >= 1),
  autonomy_level text not null default 'controlled' check (
    autonomy_level in ('assisted', 'controlled', 'extended')
  ),
  outcome_status text not null check (outcome_status in ('completed', 'failed')),
  passed_checks boolean not null default false,
  success boolean not null default false,
  quality_score numeric(5, 4) check (
    quality_score is null or (quality_score >= 0 and quality_score <= 1)
  ),
  cost_eur numeric(12, 6) not null default 0 check (cost_eur >= 0),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  retries integer not null default 0 check (retries >= 0),
  rework_count integer not null default 0 check (rework_count >= 0),
  user_correction_count integer not null default 0 check (user_correction_count >= 0),
  step_count integer not null default 0 check (step_count >= 0),
  failed_step_count integer not null default 0 check (failed_step_count >= 0),
  parallel boolean not null default false,
  models_json jsonb not null default '[]'::jsonb,
  agents_json jsonb not null default '[]'::jsonb,
  tools_json jsonb not null default '[]'::jsonb,
  steps_json jsonb not null default '[]'::jsonb,
  approvals_json jsonb not null default '{}'::jsonb,
  corrections_json jsonb not null default '{}'::jsonb,
  dimensions_json jsonb not null default '{}'::jsonb,
  result_json jsonb not null default '{}'::jsonb,
  evidence_origin text not null default 'real_mission' check (evidence_origin = 'real_mission'),
  created_at timestamptz not null default now(),
  unique (user_id, event_key),
  unique (mission_id, revision)
);

create index if not exists idx_learning_outcomes_user_created
  on public.learning_outcomes (user_id, created_at desc);
create index if not exists idx_learning_outcomes_group
  on public.learning_outcomes (user_id, task_class, complexity, intent, created_at desc);
create index if not exists idx_learning_outcomes_strategy
  on public.learning_outcomes (user_id, strategy_key);
create index if not exists idx_learning_outcomes_mission
  on public.learning_outcomes (mission_id, revision desc);

-- ---------------------------------------------------------------------------
-- 6) RLS, Grants, Policies
-- ---------------------------------------------------------------------------
alter table public.learning_strategies enable row level security;
alter table public.learning_experiments enable row level security;
alter table public.learning_insights enable row level security;
alter table public.learning_candidates enable row level security;
alter table public.learning_outcomes enable row level security;

revoke all on table public.learning_strategies from public, anon, authenticated;
revoke all on table public.learning_experiments from public, anon, authenticated;
revoke all on table public.learning_insights from public, anon, authenticated;
revoke all on table public.learning_candidates from public, anon, authenticated;
revoke all on table public.learning_outcomes from public, anon, authenticated;

grant select on table public.learning_strategies to authenticated;
grant select on table public.learning_experiments to authenticated;
grant select on table public.learning_insights to authenticated;
grant select on table public.learning_candidates to authenticated;
grant select on table public.learning_outcomes to authenticated;

grant all on table public.learning_strategies to service_role;
grant all on table public.learning_experiments to service_role;
grant all on table public.learning_insights to service_role;
grant all on table public.learning_candidates to service_role;
grant all on table public.learning_outcomes to service_role;

drop policy if exists learning_strategies_owner_select on public.learning_strategies;
create policy learning_strategies_owner_select on public.learning_strategies
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists learning_experiments_owner_select on public.learning_experiments;
create policy learning_experiments_owner_select on public.learning_experiments
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists learning_insights_owner_select on public.learning_insights;
create policy learning_insights_owner_select on public.learning_insights
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists learning_candidates_owner_select on public.learning_candidates;
create policy learning_candidates_owner_select on public.learning_candidates
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists learning_outcomes_owner_select on public.learning_outcomes;
create policy learning_outcomes_owner_select on public.learning_outcomes
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Append-only: für authenticated gibt es bewusst keine INSERT/UPDATE/DELETE-Policy.

commit;

-- Verifikation (lokal):
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public'
--   and tablename in ('learning_strategies','learning_experiments','learning_insights',
--                     'learning_candidates','learning_outcomes')
-- order by tablename;
-- Erwartung: rowsecurity = true für alle.
