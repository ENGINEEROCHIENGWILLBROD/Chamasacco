-- Run once, after secretary-access.sql. Meeting minutes with Chairman approval.
begin;
create table if not exists public.minutes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.secretary_org() references public.organizations(id) on delete cascade,
  title text not null, meet_date date not null,
  discussions text not null default '', resolutions text not null default '', actions text not null default '',
  status text not null default 'draft' check (status in ('draft','submitted','returned','approved')),
  comment text not null default '', approved_at timestamptz, created_at timestamptz not null default now()
);
alter table public.minutes enable row level security;
revoke all on public.minutes from anon, authenticated;
grant select, insert, update on public.minutes to authenticated;

drop policy if exists "read" on public.minutes;
create policy "read" on public.minutes for select to authenticated
  using (org_id = public.secretary_org() or (org_id = public.my_org() and public.is_admin()));
drop policy if exists "secretary add" on public.minutes;
create policy "secretary add" on public.minutes for insert to authenticated
  with check (org_id = public.secretary_org() and status in ('draft','submitted'));
drop policy if exists "secretary edit" on public.minutes;
create policy "secretary edit" on public.minutes for update to authenticated
  using (org_id = public.secretary_org() and status in ('draft','returned'))
  with check (org_id = public.secretary_org() and status in ('draft','submitted'));

create or replace function public.review_minutes(p_id uuid, p_approve boolean, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_org() is null or not public.is_admin() then raise exception 'Chairman only'; end if;
  update public.minutes set status = case when p_approve then 'approved' else 'returned' end,
    comment = left(coalesce(p_comment, ''), 1000), approved_at = case when p_approve then now() end
  where id = p_id and org_id = public.my_org() and status = 'submitted';
  if not found then raise exception 'These minutes are not waiting for approval'; end if;
end $$;

create or replace function public.member_minutes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' - 'comment' order by x.meet_date desc), '[]')
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active'
  join public.minutes x on x.org_id = m.org_id and x.status = 'approved'
  where l.user_id = auth.uid();
$$;
revoke all on function public.review_minutes(uuid, boolean, text), public.member_minutes() from public, anon;
grant execute on function public.review_minutes(uuid, boolean, text), public.member_minutes() to authenticated;
commit;
