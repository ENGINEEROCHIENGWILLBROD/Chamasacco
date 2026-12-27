-- Run once in the Supabase SQL Editor, after member-steps-1-to-8.sql.
-- The existing `months` column stays as 2026. No figures are moved or deleted.
-- If you ever run member-steps-1-to-8.sql again, run this file again too.
begin;
alter table public.members add column if not exists years jsonb not null default '{}'::jsonb;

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
  select coalesce(sum(x), 0) into paid from (
    select unnest(m.months) as x
    union all select e.val::numeric from jsonb_each(m.years) y, jsonb_array_elements_text(y.value) e(val)) t;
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

create or replace function public.member_savings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; o public.organizations; hist jsonb; moves jsonb; months numeric[];
  paid numeric; extra numeric; dep numeric; wd numeric;
  yr int := extract(year from now() at time zone 'Africa/Nairobi')::int;
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
   where l.user_id = auth.uid();
  if m.id is null then return null; end if;
  select * into o from public.organizations where id = m.org_id;
  if o.id is null or o.status <> 'active' then return null; end if;
  select coalesce(sum(x), 0) into paid from (
    select unnest(m.months) as x
    union all select e.val::numeric from jsonb_each(m.years) y, jsonb_array_elements_text(y.value) e(val)) t;
  select coalesce(sum(amount), 0), coalesce(jsonb_agg(jsonb_build_object('date', date, 'amount', amount, 'note', note) order by date desc), '[]')
    into extra, hist from public.contributions where member_id = m.id and org_id = m.org_id;
  select coalesce(sum(amount) filter (where kind = 'deposit'), 0), coalesce(sum(amount) filter (where kind = 'withdrawal'), 0),
    coalesce(jsonb_agg(jsonb_build_object('date', date, 'amount', amount, 'note', note, 'kind', kind) order by date desc), '[]')
    into dep, wd, moves from public.transactions where member_id = m.id and org_id = m.org_id and kind <> 'other';
  select array_agg(case when yr = 2026 then coalesce(m.months[i], 0)
      else coalesce((m.years -> yr::text ->> (i - 1))::numeric, 0) end + coalesce((select sum(amount) from public.contributions c
      where c.member_id = m.id and c.org_id = m.org_id
        and date_trunc('month', c.date) = make_date(yr, i, 1)), 0) order by i)
    into months from generate_series(1, 12) i;
  return jsonb_build_object('name', m.name, 'chama', o.name, 'year', yr,
    'expected', o.contrib_amount, 'months', months, 'history', hist, 'moves', moves,
    'deductions', m."depositDed" + m."interestDed",
    'total', greatest(0, paid - m."depositDed" - m."interestDed") + extra + dep - wd);
end $$;
commit;
