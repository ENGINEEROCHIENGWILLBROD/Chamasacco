-- Step 2: My Savings. Run after step 1. Safe to run more than once.
alter table public.transactions add column if not exists kind text not null default 'other'
  check (kind in ('deposit','withdrawal','other'));

create or replace function public.member_savings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; o public.organizations; hist jsonb; moves jsonb; months numeric[];
  paid numeric; extra numeric; dep numeric; wd numeric;
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
   where l.user_id = auth.uid();
  if m.id is null then return null; end if;
  select * into o from public.organizations where id = m.org_id;
  if o.id is null or o.status <> 'active' then return null; end if;
  select coalesce(sum(x), 0) into paid from unnest(m.months) x;
  select coalesce(sum(amount), 0), coalesce(jsonb_agg(jsonb_build_object('date', date, 'amount', amount, 'note', note) order by date desc), '[]')
    into extra, hist from public.contributions where member_id = m.id and org_id = m.org_id;
  select coalesce(sum(amount) filter (where kind = 'deposit'), 0), coalesce(sum(amount) filter (where kind = 'withdrawal'), 0),
    coalesce(jsonb_agg(jsonb_build_object('date', date, 'amount', amount, 'note', note, 'kind', kind) order by date desc), '[]')
    into dep, wd, moves from public.transactions where member_id = m.id and org_id = m.org_id and kind <> 'other';
  select array_agg(coalesce(m.months[i], 0) + coalesce((select sum(amount) from public.contributions c
      where c.member_id = m.id and c.org_id = m.org_id
        and date_trunc('month', c.date) = make_date(extract(year from now())::int, i, 1)), 0) order by i)
    into months from generate_series(1, 12) i;
  return jsonb_build_object('name', m.name, 'chama', o.name, 'year', extract(year from now())::int,
    'expected', o.contrib_amount, 'months', months, 'history', hist, 'moves', moves,
    'deductions', m."depositDed" + m."interestDed",
    'total', greatest(0, paid - m."depositDed" - m."interestDed") + extra + dep - wd);
end $$;
revoke all on function public.member_savings() from public, anon;
grant execute on function public.member_savings() to authenticated;
