-- CTRLON.APP - P0-2: Waitlist-Tabelle gegen oeffentlichen Zugriff absichern
-- Datum: 2026-12-21
--
-- Ziel:
--   * Direkter Zugriff auf public.waitlist ueber PostgREST (anon/authenticated)
--     wird vollstaendig entzogen.
--   * Der serverseitige Zugriff bleibt ausschliesslich ueber den Service-Role-Key
--     moeglich. service_role hat BYPASSRLS und benoetigt keine Policy.
--
-- Nicht destruktiv:
--   * Keine Datenaenderung (kein DELETE/TRUNCATE/DROP).
--   * Nur RLS-Aktivierung und Privilegien.
--
-- Anwenden (manuell, kontrolliert):
--   supabase db push
--   oder die Migration ueber die Supabase-SQL-Konsole/CI ausfuehren.
--   Die Migration ist erst wirksam, wenn sie angewendet UND verifiziert wurde.

begin;

alter table public.waitlist enable row level security;

-- Alle direkten Rechte der oeffentlichen und angemeldeten Rollen entziehen.
revoke all on table public.waitlist from public;
revoke all on table public.waitlist from anon;
revoke all on table public.waitlist from authenticated;

-- Serverseitigen Zugriff explizit erhalten (service_role umgeht RLS).
-- Least Privilege: die Route liest (count) und fuegt ein (insert).
grant select, insert on table public.waitlist to service_role;

commit;

-- ---------------------------------------------------------------------------
-- Verifikation (nach dem Anwenden ausfuehren)
-- ---------------------------------------------------------------------------
-- 1) RLS aktiv?
--    select relrowsecurity
--    from pg_class
--    where oid = 'public.waitlist'::regclass;
--    Erwartung: true
--
-- 2) Effektive Tabellenprivilegien:
--    select
--      has_table_privilege('anon',          'public.waitlist', 'select') as anon_select,
--      has_table_privilege('anon',          'public.waitlist', 'insert') as anon_insert,
--      has_table_privilege('authenticated', 'public.waitlist', 'select') as auth_select,
--      has_table_privilege('authenticated', 'public.waitlist', 'insert') as auth_insert,
--      has_table_privilege('service_role',  'public.waitlist', 'select') as service_select,
--      has_table_privilege('service_role',  'public.waitlist', 'insert') as service_insert;
--    Erwartung: false, false, false, false, true, true
--
-- 3) Policies pruefen (etwaige Alt-Policies fuer anon/authenticated reviewen):
--    select policyname, roles, cmd, qual, with_check
--    from pg_policies
--    where schemaname = 'public' and tablename = 'waitlist';
--    Erwartung: keine wirksame Policy fuer anon/authenticated.
--    Hinweis: Ohne Tabellen-Grants sind bestehende Policies fuer anon/authenticated
--    wirkungslos; sie muessen nicht destruktiv entfernt werden.
--
-- 4) PostgREST (mit dem oeffentlichen Anon-Key):
--    OPTIONS /rest/v1/waitlist -> Allow darf kein POST mehr enthalten
--    GET     /rest/v1/waitlist -> 401/403
--
-- 5) App-Funktion:
--    Wartelisten-Formular ausfuellen -> Eintrag wird ueber die Route mit
--    Service Role gespeichert; GET /api/waitlist liefert weiterhin den Count.
-- ---------------------------------------------------------------------------
