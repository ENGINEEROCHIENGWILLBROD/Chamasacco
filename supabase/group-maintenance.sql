-- Maintenance for chosen groups. Run once in the Supabase SQL Editor. Safe to run again.
begin;
create table if not exists public.org_maintenance (org_id uuid primary key references public.organizations(id) on delete cascade);
alter table public.org_maintenance enable row level security;
revoke all on public.org_maintenance from anon, authenticated;

create or replace function public.is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where lower(a.email) = lower(auth.jwt() ->> 'email')
    and a.role = 'super_admin' and a.revoked_at is null);
$$;

create or replace function public.maintenance_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.org_maintenance where public.is_platform_owner();
$$;

create or replace function public.maintenance_set(p_orgs uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_owner() then raise exception 'Only the Super Admin can do this'; end if;
  delete from public.org_maintenance where true;
  insert into public.org_maintenance select distinct unnest(p_orgs);
end $$;

-- Is the signed-in leader's or member's group under maintenance?
create or replace function public.my_maintenance() returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.is_platform_owner() and exists (select 1 from public.org_maintenance x where x.org_id in (
    select a.org_id from public.app_admins a where lower(a.email) = lower(auth.jwt() ->> 'email')
    union all
    select m.org_id from public.member_logins l join public.members m on m.id = l.member_id where l.user_id = auth.uid()));
$$;
revoke all on function public.is_platform_owner(), public.maintenance_orgs(), public.maintenance_set(uuid[]), public.my_maintenance() from public, anon;
grant execute on function public.is_platform_owner(), public.maintenance_orgs(), public.maintenance_set(uuid[]), public.my_maintenance() to authenticated;
commit;
