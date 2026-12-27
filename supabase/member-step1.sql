-- Step 1: Member Dashboard. Safe to run more than once.
create table if not exists public.member_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  member_id uuid not null unique references public.members(id) on delete cascade
);
-- No policies: only the function below (and you) can read this table.
alter table public.member_logins enable row level security;

alter table public.organizations add column if not exists contrib_amount numeric;
alter table public.organizations add column if not exists contrib_day int check (contrib_day between 1 and 28);

-- Takes no arguments, so a member can only ever get their own record.
create or replace function public.member_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; o public.organizations; paid numeric; extra numeric; acts jsonb; due date;
  today date := (now() at time zone 'Africa/Nairobi')::date;
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
   where l.user_id = auth.uid();
  if m.id is null then return null; end if;
  select * into o from public.organizations where id = m.org_id;
  if o.id is null or o.status <> 'active' then return null; end if;
  select coalesce(sum(x), 0) into paid from unnest(m.months) x;
  select coalesce(sum(amount), 0) into extra from public.contributions
   where member_id = m.id and org_id = m.org_id;
  select coalesce(jsonb_agg(t order by t.date desc), '[]') into acts from (
    select * from (
      select 'Contribution' as type, amount, date, note from public.contributions where member_id = m.id and org_id = m.org_id
      union all select 'Loan', amount, date, note from public.loans where member_id = m.id and org_id = m.org_id
      union all select 'Transaction', amount, date, note from public.transactions where member_id = m.id and org_id = m.org_id
    ) a order by date desc limit 8) t;
  if o.contrib_day is not null then
    due := date_trunc('month', today)::date + (o.contrib_day - 1);
    if due < today then due := (due + interval '1 month')::date; end if;
  end if;
  return jsonb_build_object('name', m.name, 'chama', o.name,
    'savings', greatest(0, paid - m."depositDed" - m."interestDed") + extra,
    'contributions', paid + extra, 'loan', m.loan,
    'due_date', due, 'due_amount', o.contrib_amount, 'activity', acts);
end $$;
revoke all on function public.member_dashboard() from public, anon;
grant execute on function public.member_dashboard() to authenticated;
