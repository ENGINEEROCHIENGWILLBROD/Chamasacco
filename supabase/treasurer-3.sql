-- Run once, after treasurer-2.sql. Withdrawals, expenses and approvals.
begin;
create table if not exists public.money_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('withdrawal','expense')),
  member_id uuid, member text not null default '', category text not null default '',
  amount numeric not null check (amount > 0), note text not null default '',
  method text not null default '', pay_ref text not null default '',
  ref text not null default 'SR-' || lpad(nextval('public.receipt_no')::text, 6, '0'),
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  created_by text not null, decided_by text not null default '', remark text not null default '',
  decided_at timestamptz, paid_on date, created_at timestamptz not null default now()
);
create unique index if not exists money_pay_ref on public.money_requests (org_id, upper(pay_ref)) where pay_ref <> '';
alter table public.money_requests enable row level security;
revoke all on public.money_requests from anon, authenticated;
drop trigger if exists audit on public.money_requests;
create trigger audit after insert or update or delete on public.money_requests for each row execute function public.write_audit();

-- Same formula as the member portal, so both show the same balance.
create or replace function public.savings_of(m public.members) returns numeric
language sql stable security definer set search_path = '' as $$
  select greatest(0, (select coalesce(sum(x), 0) from (select unnest(m.months) x union all
      select e.v::numeric from jsonb_each(m.years) y, jsonb_array_elements_text(y.value) e(v)) g)
      - m."depositDed" - m."interestDed")
    + (select coalesce(sum(amount), 0) from public.contributions where member_id = m.id and org_id = m.org_id)
    + (select coalesce(sum(case kind when 'deposit' then amount when 'withdrawal' then -amount else 0 end), 0)
       from public.transactions where member_id = m.id and org_id = m.org_id);
$$;

create or replace function public.tr_request(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); m public.members; k text := p ->> 'kind';
  amt numeric := round((p ->> 'amount')::numeric, 2); held numeric;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if amt is null or amt <= 0 or amt > 100000000 then raise exception 'Enter a valid amount'; end if;
  perform pg_advisory_xact_lock(hashtext(org::text));
  if k = 'withdrawal' then
    select * into m from public.members where id = (p ->> 'member_id')::uuid and org_id = org;
    if m.id is null then raise exception 'Member not found'; end if;
    select coalesce(sum(amount), 0) into held from public.money_requests
      where member_id = m.id and org_id = org and status in ('pending','approved');
    if amt > public.savings_of(m) - held then raise exception 'Amount is above the available savings'; end if;
  elsif length(trim(coalesce(p ->> 'note', ''))) < 3 then raise exception 'Describe the expense';
  end if;
  insert into public.money_requests (org_id, kind, member_id, member, category, amount, note, created_by)
  values (org, k, m.id, coalesce(m.name, ''), coalesce(p ->> 'category', ''), amt,
    left(coalesce(p ->> 'note', ''), 300), auth.jwt() ->> 'email');
end $$;

create or replace function public.chair_money(p_id uuid, p_approve boolean, p_remark text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_org() is null or not public.is_admin() then raise exception 'Chairman only'; end if;
  if not p_approve and length(trim(coalesce(p_remark, ''))) < 3 then raise exception 'Give a reason for rejecting'; end if;
  update public.money_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.jwt() ->> 'email', decided_at = now(), remark = left(coalesce(p_remark, ''), 300)
  where id = p_id and org_id = public.my_org() and status = 'pending'
    and lower(created_by) <> lower(auth.jwt() ->> 'email');
  if not found then raise exception 'This request is not waiting for your approval'; end if;
end $$;

create or replace function public.chair_pending_money() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by created_at), '[]') from public.money_requests r
  where r.org_id = public.my_org() and public.is_admin() and r.status = 'pending';
$$;

create or replace function public.tr_pay_request(p_id uuid, p_method text, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); r public.money_requests; m public.members;
  today date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if org is null then raise exception 'Not allowed'; end if;
  update public.money_requests set status = 'paid', paid_on = today, method = p_method,
    pay_ref = upper(trim(coalesce(p_ref, '')))
  where id = p_id and org_id = org and status = 'approved' returning * into r;
  if r.id is null then raise exception 'This request is not approved'; end if;
  if r.kind = 'withdrawal' then
    select * into m from public.members where id = r.member_id and org_id = org;
    if m.id is null or r.amount > public.savings_of(m) then raise exception 'Savings are no longer enough'; end if;
    insert into public.transactions (org_id, member_id, member, kind, amount, date, note)
    values (org, m.id, m.name, 'withdrawal', r.amount, today, 'Withdrawal ' || r.ref);
  end if;
end $$;

create or replace function public.tr_money() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'requests', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]')
      from public.money_requests r where r.org_id = org),
    'savings', (select coalesce(jsonb_object_agg(m.id, public.savings_of(m)), '{}') from public.members m where m.org_id = org));
end $$;

revoke all on function public.savings_of(public.members) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['tr_request(jsonb)','chair_money(uuid, boolean, text)','chair_pending_money()',
    'tr_pay_request(uuid, text, text)','tr_money()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated using (
  (org_id = public.secretary_org() and area in ('members','minutes','records','events','elections'))
  or (org_id = public.my_org() and public.is_admin())
  or (org_id = public.treasurer_org() and area in ('contributions','other_receipts','group_settings','loan_accounts','loan_repayments','money_requests')));
commit;
