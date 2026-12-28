-- Run once, after treasurer-6.sql. Dividends, shared in proportion to current savings.
begin;
alter table public.money_requests drop constraint if exists money_requests_kind_check;
alter table public.money_requests add constraint money_requests_kind_check check (kind in ('withdrawal','expense','dividend'));
create or replace function public.tr_request(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); m public.members; k text := p ->> 'kind';
  amt numeric := round((p ->> 'amount')::numeric, 2); held numeric;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if amt is null or amt <= 0 or amt > 100000000 then raise exception 'Enter a valid amount'; end if;
  if k is null or k not in ('withdrawal','expense') then raise exception 'Unknown request'; end if;
  perform pg_advisory_xact_lock(hashtext(org::text));
  if k = 'withdrawal' then
    select * into m from public.members where id = (p ->> 'member_id')::uuid and org_id = org;
    if m.id is null then raise exception 'Member not found'; end if;
    select coalesce(sum(amount), 0) into held from public.money_requests
      where member_id = m.id and org_id = org and status in ('pending','approved') and kind = 'withdrawal';
    if amt > public.savings_of(m) - held then raise exception 'Amount is above the available savings'; end if;
  elsif length(trim(coalesce(p ->> 'note', ''))) < 3 then raise exception 'Describe the expense';
  end if;
  insert into public.money_requests (org_id, kind, member_id, member, category, amount, note, created_by)
  values (org, k, m.id, coalesce(m.name, ''), coalesce(p ->> 'category', ''), amt,
    left(coalesce(p ->> 'note', ''), 300), auth.jwt() ->> 'email');
end $$;

create or replace function public.tr_dividend(p_total numeric, p_year int) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); n int;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if p_total is null or p_total <= 0 or p_total > 100000000 then raise exception 'Enter a valid amount'; end if;
  if p_year is null or p_year not between 2020 and extract(year from now())::int then raise exception 'Check the year'; end if;
  perform pg_advisory_xact_lock(hashtext(org::text));
  if exists (select 1 from public.money_requests where org_id = org and kind = 'dividend'
      and category = p_year::text and status <> 'rejected') then
    raise exception 'Dividends for this year are already declared'; end if;
  insert into public.money_requests (org_id, kind, member_id, member, category, amount, note, created_by)
  select org, 'dividend', x.id, x.name, p_year::text, trunc(p_total * x.s / sum(x.s) over (), 2),
    'Dividend ' || p_year, auth.jwt() ->> 'email'
  from (select m.id, m.name, public.savings_of(m) s from public.members m where m.org_id = org and m.status <> 'left') x
  where x.s > 0 and trunc(p_total * x.s / (select sum(public.savings_of(z)) from public.members z
    where z.org_id = org and z.status <> 'left'), 2) > 0;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No member has savings to share by'; end if;
end $$;
revoke all on function public.tr_dividend(numeric, int) from public, anon;
grant execute on function public.tr_dividend(numeric, int) to authenticated;
commit;
