create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.my_org() references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('announcement','meeting','agm','deadline','update','emergency')),
  title text not null check (length(title) between 1 and 120),
  body text not null default '' check (length(body) <= 2000),
  event_date date,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists "own organization" on public.announcements;
create policy "own organization" on public.announcements for all to authenticated
  using (org_id = public.my_org() and public.is_admin())
  with check (org_id = public.my_org() and public.is_admin());
revoke all on public.announcements from anon, authenticated;
grant select, insert, delete on public.announcements to authenticated;

create or replace function public.member_announcements() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_agg(to_jsonb(a) - 'org_id' order by (a.kind = 'emergency') desc, a.created_at desc), '[]')
            from public.announcements a where a.org_id = m.org_id)
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
$$;
revoke all on function public.member_announcements() from public, anon;
grant execute on function public.member_announcements() to authenticated;
