-- CTRLON.APP - Basis-Tabelle fuer die Waitlist (lokale Reproduzierbarkeit)
-- Datum: 2026-12-20
--
-- Hintergrund:
--   Die Migration 20261221000000_waitlist_rls.sql setzt public.waitlist voraus
--   (RLS aktivieren, Rechte entziehen). Eine Create-Migration existierte im Repo
--   nicht; auf einer frischen lokalen Instanz schlug die RLS-Migration deshalb
--   mit "relation public.waitlist does not exist" fehl.
--
-- Sicherheitsprinzipien:
--   * Idempotent und nicht destruktiv (create table/index if not exists, keine
--     Datenaenderung, kein DROP/DELETE/TRUNCATE).
--   * Keine oeffentlichen Rechte: RLS, Revoke und Grants erfolgen in
--     20261221000000_waitlist_rls.sql. Direkter PostgREST-Zugriff ist damit aus.
--   * Schreibzugriff ausschliesslich serverseitig ueber service_role.
--   * Spalten entsprechen exakt dem Insert der Route /api/waitlist
--     (email, name, usage_type, interest). Unique-Index auf email liefert bei
--     Doppelanmeldung SQLSTATE 23505, das die Route als "bereits eingetragen"
--     behandelt.
--
-- Nicht fuer die produktive DB freigegeben; lokale Anwendung ueber
-- "supabase start" / "supabase migration up".

begin;

create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 254),
  name text check (name is null or char_length(name) <= 120),
  usage_type text check (
    usage_type is null or usage_type in ('privat', 'team', 'unternehmen')
  ),
  interest text[] not null default '{}',
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- E-Mail ist eindeutig (Case-insensitive, die Route normalisiert auf lowercase).
create unique index if not exists waitlist_email_lower_key
  on public.waitlist (lower(email));

commit;
