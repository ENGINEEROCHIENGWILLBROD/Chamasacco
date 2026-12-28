-- Run once, after treasurer-9.sql. Savings targets and in-app repayment reminders.
begin;
create table if not exists public.savings_targets (
  member_id uuid primary key references public.members(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  amount numeric not null check (amount > 0), by_date date not null
);
create table if not exists public.member_reminders (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  message text not null, created_at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['savings_targets','member_reminders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create or replace function public.tr_set_target(p_member uuid, p_amount numeric, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null or not exists (select 1 from public.members where id = p_member and org_id = org) then raise exception 'Not allowed'; end if;
  insert into public.savings_targets (member_id, org_id, amount, by_date) values (p_member, org, p_amount, p_date)
  on conflict (member_id) do update set amount = excluded.amount, by_date = excluded.by_date;
end $$;

create or replace function public.tr_remind(p_member uuid, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null or not exists (select 1 from public.members where id = p_member and org_id = org) then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_message, ''))) < 3 then raise exception 'Write a message'; end if;
  if exists (select 1 from public.member_reminders where member_id = p_member and created_at > now() - interval '1 day')
    then raise exception 'A reminder was already sent in the last 24 hours'; end if;
  insert into public.member_reminders (member_id, org_id, message) values (p_member, org, left(p_message, 300));
end $$;

create or replace function public.tr_targets() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'phone', m.phone, 'savings', public.savings_of(m),
      'target', t.amount, 'by', t.by_date) order by m.name), '[]')
    from public.members m left join public.savings_targets t on t.member_id = m.id and t.org_id = org
    where m.org_id = org and m.status <> 'left');
end $$;

create or replace function public.member_goals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('savings', public.savings_of(m), 'target', t.amount, 'by', t.by_date,
    'reminders', (select coalesce(jsonb_agg(jsonb_build_object('date', r.created_at::date, 'message', r.message) order by r.created_at desc), '[]')
      from public.member_reminders r where r.member_id = m.id and r.org_id = m.org_id))
  from public.member_logins l join public.members m on m.id = l.member_id
  left join public.savings_targets t on t.member_id = m.id and t.org_id = m.org_id
  where l.user_id = auth.uid();
$$;

do $$ declare f text; begin
  foreach f in array array['tr_set_target(uuid, numeric, date)','tr_remind(uuid, text)','tr_targets()','member_goals()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
commit;
