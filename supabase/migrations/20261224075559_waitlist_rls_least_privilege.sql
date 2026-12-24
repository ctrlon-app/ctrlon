-- Production least-privilege grants for the server-side waitlist API.
begin;
alter table public.waitlist enable row level security;
revoke all on table public.waitlist from public, anon, authenticated;
grant select, insert on table public.waitlist to service_role;
commit;
