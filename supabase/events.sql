-- Run once in the Supabase SQL Editor, after documents.sql. Events and audit log.
begin;
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.secretary_org() references public.organizations(id) on delete cascade,
  title text not null, event_date date not null, event_time time,
  venue text not null default '', details text not null default '',
  created_at timestamptz not null default now()
);
alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
grant select, insert, update, delete on public.events to authenticated;
drop policy if exists "chairman read" on public.events;
create policy "chairman read" on public.events for select to authenticated
  using (org_id = public.my_org() and public.is_admin());
drop policy if exists "secretary" on public.events;
create policy "secretary" on public.events for all to authenticated
  using (org_id = public.secretary_org()) with check (org_id = public.secretary_org());

create or replace function public.member_events() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(e) - 'org_id' order by e.event_date), '[]')
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active'
  join public.events e on e.org_id = m.org_id
  where l.user_id = auth.uid() and e.event_date >= (now() at time zone 'Africa/Nairobi')::date;
$$;
revoke all on function public.member_events() from public, anon;
grant execute on function public.member_events() to authenticated;

-- Audit log: written only by the database, so it cannot be edited from the app.
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null, actor text not null default '',
  action text not null, area text not null, item text not null default '',
  at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated
  using (org_id = public.secretary_org() or (org_id = public.my_org() and public.is_admin()));

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if r ->> 'org_id' is not null then
    insert into public.audit_log (org_id, actor, action, area, item)
    values ((r ->> 'org_id')::uuid, coalesce(auth.jwt() ->> 'email', 'system'),
      case tg_op when 'INSERT' then 'Added' when 'UPDATE' then 'Changed' else 'Deleted' end,
      tg_table_name, coalesce(r ->> 'title', r ->> 'name', ''));
  end if;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['members','minutes','records','events'] loop
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t);
  end loop;
end $$;
commit;
