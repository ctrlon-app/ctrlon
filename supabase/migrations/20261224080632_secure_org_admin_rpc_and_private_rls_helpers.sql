-- Keep auth.uid()-based RLS helpers outside the exposed public API.
-- Server routes use a separate service-role-only helper with the verified user ID.
begin;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
create or replace function private.ctrlon_is_org_member(p_org_id uuid)
returns boolean language sql stable security definer
set search_path=public,pg_temp as $$
  select exists(select 1 from public.organization_members m
    where m.organization_id=p_org_id and m.user_id=auth.uid());
$$;
create or replace function private.ctrlon_is_org_admin(p_org_id uuid)
returns boolean language sql stable security definer
set search_path=public,pg_temp as $$
  select exists(select 1 from public.organization_members m
    where m.organization_id=p_org_id and m.user_id=auth.uid()
      and m.role in ('owner','admin'));
$$;
revoke all on function private.ctrlon_is_org_member(uuid) from public, anon;
revoke all on function private.ctrlon_is_org_admin(uuid) from public, anon;
grant execute on function private.ctrlon_is_org_member(uuid) to authenticated, service_role;
grant execute on function private.ctrlon_is_org_admin(uuid) to authenticated, service_role;
create or replace function public.ctrlon_is_org_admin_for_user(
  p_org_id uuid,p_user_id uuid
) returns boolean language sql stable security definer
set search_path=public,pg_temp as $$
  select p_user_id is not null and exists(
    select 1 from public.organization_members m
    where m.organization_id=p_org_id and m.user_id=p_user_id
      and m.role in ('owner','admin'));
$$;
revoke all on function public.ctrlon_is_org_admin_for_user(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.ctrlon_is_org_admin_for_user(uuid,uuid) to service_role;
drop policy if exists organizations_select_member on public.organizations;
create policy organizations_select_member on public.organizations
for select to authenticated
using(owner_id=(select auth.uid()) or private.ctrlon_is_org_member(id));
drop policy if exists organization_members_select_member on public.organization_members;
create policy organization_members_select_member on public.organization_members
for select to authenticated
using(user_id=(select auth.uid()) or private.ctrlon_is_org_member(organization_id));
drop policy if exists organization_members_insert_admin on public.organization_members;
create policy organization_members_insert_admin on public.organization_members
for insert to authenticated with check(
  private.ctrlon_is_org_admin(organization_id) or exists(
    select 1 from public.organizations o
    where o.id=organization_id and o.owner_id=(select auth.uid())));
drop policy if exists organization_members_update_admin on public.organization_members;
create policy organization_members_update_admin on public.organization_members
for update to authenticated
using(
  (private.ctrlon_is_org_admin(organization_id) and role<>'owner') or exists(
    select 1 from public.organizations o
    where o.id=organization_id and o.owner_id=(select auth.uid())))
with check(
  (private.ctrlon_is_org_admin(organization_id) and role in ('admin','member')) or exists(
    select 1 from public.organizations o
    where o.id=organization_id and o.owner_id=(select auth.uid())));
drop policy if exists organization_members_delete_admin on public.organization_members;
create policy organization_members_delete_admin on public.organization_members
for delete to authenticated
using(
  user_id=(select auth.uid()) or private.ctrlon_is_org_admin(organization_id) or exists(
    select 1 from public.organizations o
    where o.id=organization_id and o.owner_id=(select auth.uid())));
drop function if exists public.ctrlon_is_org_member(uuid);
drop function if exists public.ctrlon_is_org_admin(uuid);
commit;
