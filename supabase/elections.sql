-- Run once in the Supabase SQL Editor, after events.sql. Election results (no in-app voting).
begin;
create table if not exists public.elections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.secretary_org() references public.organizations(id) on delete cascade,
  title text not null, elect_date date not null,
  winner text not null, results text not null default '',
  created_at timestamptz not null default now()
);
alter table public.elections enable row level security;
revoke all on public.elections from anon, authenticated;
grant select, insert, update, delete on public.elections to authenticated;
drop policy if exists "chairman read" on public.elections;
create policy "chairman read" on public.elections for select to authenticated
  using (org_id = public.my_org() and public.is_admin());
drop policy if exists "secretary" on public.elections;
create policy "secretary" on public.elections for all to authenticated
  using (org_id = public.secretary_org()) with check (org_id = public.secretary_org());

create or replace function public.member_elections() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(e) - 'org_id' order by e.elect_date desc), '[]')
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active'
  join public.elections e on e.org_id = m.org_id
  where l.user_id = auth.uid();
$$;
revoke all on function public.member_elections() from public, anon;
grant execute on function public.member_elections() to authenticated;

drop trigger if exists audit on public.elections;
create trigger audit after insert or update or delete on public.elections
  for each row execute function public.write_audit();
commit;
