-- CTRLON.APP - Kontaktnachrichten (lokale Reproduzierbarkeit)
-- Datum: 2026-12-23
--
-- Ziel:
--   * Nachrichten aus dem Kontaktformular (/kontakt -> POST /api/contact)
--     serverseitig persistieren.
--   * Kein oeffentlicher Zugriff: RLS aktiv, alle Rechte fuer public/anon/
--     authenticated entzogen. Schreiben/Lesen ausschliesslich ueber service_role
--     in der Route.
--
-- Sicherheitsprinzipien:
--   * Idempotent und nicht destruktiv (create table/index if not exists, keine
--     Datenaenderung, kein DROP/DELETE/TRUNCATE).
--   * Keine oeffentlichen Rechte; Grants nur fuer service_role.
--
-- Nicht fuer die produktive DB freigegeben; lokale Anwendung ueber
-- "supabase migration up" bzw. "supabase start".

begin;

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254),
  message text not null check (char_length(message) between 10 and 4000),
  created_at timestamptz not null default now()
);

alter table public.contact_messages enable row level security;

revoke all on table public.contact_messages from public;
revoke all on table public.contact_messages from anon;
revoke all on table public.contact_messages from authenticated;

-- Least Privilege: die Route liest (optional) und fuegt ein (insert).
grant select, insert on table public.contact_messages to service_role;

commit;
