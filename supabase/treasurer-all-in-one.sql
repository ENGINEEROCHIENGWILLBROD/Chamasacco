-- All Treasurer SQL, stages 3-12. Run after treasurer-2.sql. All or nothing, except daily reminders at the end.
begin;

-- ===== stage 3 =====
-- Run once, after treasurer-2.sql. Withdrawals, expenses and approvals.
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

-- ===== stage 4 =====
-- Run once, after treasurer-3.sql. Cashbook, bank and M-Pesa, reconciliation.
-- Opening balances and movements between accounts. Never edited or deleted.
create table if not exists public.cash_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  from_acct text not null check (from_acct in ('','Cash','Bank','M-Pesa')),
  to_acct text not null check (to_acct in ('Cash','Bank','M-Pesa')),
  amount numeric not null check (amount <> 0 and (amount > 0 or from_acct = '')),
  date date not null, note text not null default '',
  ref text not null default 'SR-' || lpad(nextval('public.receipt_no')::text, 6, '0'),
  created_at timestamptz not null default now(), check (from_acct <> to_acct)
);
-- Which entries were checked against a statement, and the account for entries saved without one.
create table if not exists public.cash_marks (
  org_id uuid not null references public.organizations(id) on delete cascade,
  ref text not null, account text not null default '', matched boolean not null default false,
  primary key (org_id, ref)
);
do $$ declare t text; begin
  foreach t in array array['cash_entries','cash_marks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t);
  end loop;
end $$;

create or replace function public.tr_cash_add(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); d date := (p ->> 'date')::date;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if d is null or d > (now() at time zone 'Africa/Nairobi')::date then raise exception 'The date cannot be in the future'; end if;
  insert into public.cash_entries (org_id, from_acct, to_acct, amount, date, note)
  values (org, coalesce(p ->> 'from', ''), p ->> 'to', round((p ->> 'amount')::numeric, 2), d, left(coalesce(p ->> 'note', ''), 300));
end $$;

create or replace function public.tr_cash_mark(p_ref text, p_account text, p_matched boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  if p_account not in ('','Cash','Bank','M-Pesa') then raise exception 'Unknown account'; end if;
  insert into public.cash_marks (org_id, ref, account, matched) values (org, p_ref, p_account, p_matched)
  on conflict (org_id, ref) do update set account = excluded.account, matched = excluded.matched;
end $$;

create or replace function public.tr_cashbook() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); res jsonb;
begin
  if org is null then raise exception 'Not allowed'; end if;
  with b(key, date, at, ref, what, acct, code, amt) as (
    select ref, date, created_at, ref, category || ' · ' || member, method, pay_ref, amount from public.contributions where org_id = org
    union all select ref, date, created_at, ref, category || ' · ' || member, method, pay_ref, amount from public.other_receipts where org_id = org
    union all select ref, date, created_at, ref, 'Loan repayment · ' || member, method, pay_ref, amount from public.loan_repayments where org_id = org
    union all select 'L-' || id, disbursed_on, created_at, 'LOAN', 'Loan paid out · ' || member, '', pay_ref, -principal
      from public.loan_accounts where org_id = org and disbursed_on is not null
    union all select ref, paid_on, created_at, ref, initcap(kind) || ' · ' || coalesce(nullif(member, ''), category), method, pay_ref, -amount
      from public.money_requests where org_id = org and status = 'paid'
    union all select ref, date, created_at, ref, 'Opening balance', to_acct, note, amount from public.cash_entries where org_id = org and from_acct = ''
    union all select ref || '-out', date, created_at, ref, 'Moved to ' || to_acct, from_acct, note, -amount from public.cash_entries where org_id = org and from_acct <> ''
    union all select ref || '-in', date, created_at, ref, 'Moved from ' || from_acct, to_acct, note, amount from public.cash_entries where org_id = org and from_acct <> ''
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', b.key, 'date', b.date, 'ref', b.ref, 'what', b.what,
      'account', coalesce(nullif(b.acct, ''), k.account, ''), 'fixed', b.acct <> '', 'code', b.code,
      'amount', b.amt, 'matched', coalesce(k.matched, false)) order by b.date, b.at), '[]')
    into res from b left join public.cash_marks k on k.org_id = org and k.ref = b.key;
  return res;
end $$;

do $$ declare f text; begin
  foreach f in array array['tr_cash_add(jsonb)','tr_cash_mark(text, text, boolean)','tr_cashbook()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated using (
  (org_id = public.secretary_org() and area in ('members','minutes','records','events','elections'))
  or (org_id = public.my_org() and public.is_admin())
  or (org_id = public.treasurer_org() and area in ('contributions','other_receipts','group_settings','loan_accounts','loan_repayments','money_requests','cash_entries','cash_marks')));

-- ===== stage 5 =====
-- Run once, after treasurer-4.sql. Money records cannot be edited or deleted from the app.
revoke update, delete, truncate on public.contributions, public.loans, public.transactions from anon, authenticated;

-- A member with money records is marked Left, not deleted.
create or replace function public.keep_money_members() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and public.member_has_money(old.id) then
    raise exception 'This member has money records. Mark them as Left instead.';
  end if;
  return old;
end $$;
create or replace function public.member_has_money(p_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare t text; found_one boolean;
begin
  foreach t in array array['contributions','other_receipts','loans','transactions','loan_accounts','money_requests'] loop
    execute format('select exists (select 1 from public.%I x join public.members m on m.id = x.member_id and m.org_id = x.org_id
      where m.id = $1 and m.org_id = public.my_org())', t) into found_one using p_id;
    if found_one then return true; end if;
  end loop;
  return false;
end $$;
revoke all on function public.member_has_money(uuid) from public, anon;
grant execute on function public.member_has_money(uuid) to authenticated;
drop trigger if exists keep_money on public.members;
create trigger keep_money before delete on public.members for each row execute function public.keep_money_members();

-- ===== stage 6 =====
-- Run once, after treasurer-5.sql. Fines and penalties.
create table if not exists public.fines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null, member text not null,
  category text not null check (category in ('Late contribution','Meeting absence','Other')),
  amount numeric not null check (amount > 0), date date not null, note text not null default '',
  cancelled text not null default '', created_at timestamptz not null default now()
);
-- Payments are ordinary receipts, so they reach the cashbook and can be reversed like any other.
create table if not exists public.fine_payments (
  receipt_id uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  fine_id uuid not null references public.fines(id) on delete cascade
);
do $$ declare t text; begin
  foreach t in array array['fines','fine_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
drop trigger if exists audit on public.fines;
create trigger audit after insert or update or delete on public.fines for each row execute function public.write_audit();

create or replace function public.fine_paid(p_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(o.amount), 0) from public.other_receipts o join public.fine_payments p
    on p.receipt_id = o.id or p.receipt_id = o.reverses where p.fine_id = p_id;
$$;

create or replace function public.tr_fine(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); m public.members; d date := (p ->> 'date')::date;
begin
  if org is null then raise exception 'Not allowed'; end if;
  select * into m from public.members where id = (p ->> 'member_id')::uuid and org_id = org;
  if m.id is null then raise exception 'Member not found'; end if;
  if d is null or d > (now() at time zone 'Africa/Nairobi')::date then raise exception 'The date cannot be in the future'; end if;
  insert into public.fines (org_id, member_id, member, category, amount, date, note)
  values (org, m.id, m.name, p ->> 'category', round((p ->> 'amount')::numeric, 2), d, left(coalesce(p ->> 'note', ''), 300));
end $$;

create or replace function public.tr_fine_pay(p_id uuid, p_amount numeric, p_method text, p_ref text) returns text
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); f public.fines; amt numeric := round(p_amount, 2); r text;
begin
  if org is null then raise exception 'Not allowed'; end if;
  select * into f from public.fines where id = p_id and org_id = org and cancelled = '' for update;
  if f.id is null then raise exception 'Fine not found'; end if;
  if amt is null or amt <= 0 or amt > f.amount - public.fine_paid(f.id) then raise exception 'Amount must be between 1 and the balance'; end if;
  if p_method not in ('Cash','M-Pesa','Bank') then raise exception 'Choose a payment method'; end if;
  if trim(coalesce(p_ref, '')) <> '' and exists (select 1 from public.contributions c where c.org_id = org
      and upper(c.pay_ref) = upper(trim(p_ref)) and c.reverses is null and not c.reversed)
    then raise exception 'This payment reference is already recorded'; end if;
  with x as (insert into public.other_receipts (org_id, member_id, member, amount, date, note, category, method, pay_ref)
      values (org, f.member_id, f.member, amt, (now() at time zone 'Africa/Nairobi')::date, f.category, 'Fine', p_method,
        upper(trim(coalesce(p_ref, '')))) returning id, ref),
    y as (insert into public.fine_payments (receipt_id, org_id, fine_id) select id, org, f.id from x)
  select ref into r from x;
  return r;
end $$;

create or replace function public.tr_fine_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.treasurer_org() is null then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update public.fines set cancelled = left(trim(p_reason), 300)
    where id = p_id and org_id = public.treasurer_org() and cancelled = '' and public.fine_paid(id) = 0;
  if not found then raise exception 'Only an unpaid fine can be cancelled'; end if;
end $$;

create or replace function public.tr_fines() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('paid', public.fine_paid(f.id)) order by f.date desc, f.created_at desc), '[]')
    from public.fines f where f.org_id = org);
end $$;

revoke all on function public.fine_paid(uuid) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['tr_fine(jsonb)','tr_fine_pay(uuid, numeric, text, text)','tr_fine_cancel(uuid, text)','tr_fines()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Members with fines are kept too.
create or replace function public.member_has_money(p_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare t text; found_one boolean;
begin
  foreach t in array array['contributions','other_receipts','loans','transactions','loan_accounts','money_requests','fines'] loop
    execute format('select exists (select 1 from public.%I x join public.members m on m.id = x.member_id and m.org_id = x.org_id
      where m.id = $1 and m.org_id = public.my_org())', t) into found_one using p_id;
    if found_one then return true; end if;
  end loop;
  return false;
end $$;

drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated using (
  (org_id = public.secretary_org() and area in ('members','minutes','records','events','elections'))
  or (org_id = public.my_org() and public.is_admin())
  or (org_id = public.treasurer_org() and area in ('contributions','other_receipts','group_settings','loan_accounts','loan_repayments','money_requests','cash_entries','cash_marks','fines')));

-- ===== stage 7 =====
-- Run once, after treasurer-6.sql. Dividends, shared in proportion to current savings.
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

-- ===== stage 8 =====
-- Run once, after treasurer-7.sql. Treasurer confirms member payments; members request withdrawals.
alter table public.money_requests drop constraint if exists money_requests_status_check;
alter table public.money_requests add constraint money_requests_status_check
  check (status in ('requested','pending','approved','rejected','paid'));

create or replace function public.tr_payments() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('member', m.name) order by p.created_at), '[]')
    from public.member_payments p join public.members m on m.id = p.member_id and m.org_id = p.org_id
    where p.org_id = org and p.status = 'pending');
end $$;

create or replace function public.tr_decide_payment(p_id uuid, p_ok boolean, p_reason text, p_category text, p_loan uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); p public.member_payments; j jsonb;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if not p_ok and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update public.member_payments set status = case when p_ok then 'confirmed' else 'rejected' end,
    issue = case when p_ok then issue else left(p_reason, 300) end
    where id = p_id and org_id = org and status = 'pending' returning * into p;
  if p.id is null then raise exception 'Payment already decided'; end if;
  if not p_ok or p.purpose = 'issue' then return; end if;
  j := jsonb_build_object('member_id', p.member_id, 'amount', p.amount, 'date', least(p.paid_on, (now() at time zone 'Africa/Nairobi')::date),
    'method', 'M-Pesa', 'pay_ref', p.code, 'category', p_category, 'loan_id', p_loan, 'note', 'Submitted by member');
  if p.purpose = 'contribution' then perform public.tr_record(j);
  else
    if not exists (select 1 from public.loan_accounts where id = p_loan and org_id = org and member_id = p.member_id)
      then raise exception 'Choose this member''s loan'; end if;
    perform public.tr_repay(j);
  end if;
end $$;

create or replace function public.member_withdraw(p_amount numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members; amt numeric := round(p_amount, 2);
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
    join public.organizations o on o.id = mm.org_id and o.status = 'active' where l.user_id = auth.uid();
  if m.id is null then raise exception 'No member account'; end if;
  perform pg_advisory_xact_lock(hashtext(m.org_id::text));
  if exists (select 1 from public.money_requests where member_id = m.id and org_id = m.org_id and status in ('requested','pending','approved')
      and kind = 'withdrawal') then raise exception 'You already have a withdrawal in progress'; end if;
  if amt is null or amt <= 0 or amt > public.savings_of(m) then raise exception 'Amount must be within your savings'; end if;
  insert into public.money_requests (org_id, kind, member_id, member, amount, note, status, created_by)
  values (m.org_id, 'withdrawal', m.id, m.name, amt, left(coalesce(p_note, ''), 300), 'requested', coalesce(auth.jwt() ->> 'email', 'member'));
end $$;

create or replace function public.member_withdrawals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]') from public.money_requests r
  join public.member_logins l on l.member_id = r.member_id where l.user_id = auth.uid() and r.kind = 'withdrawal';
$$;

create or replace function public.tr_forward(p_id uuid, p_ok boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  if not p_ok and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  update public.money_requests set status = case when p_ok then 'pending' else 'rejected' end,
    remark = left(coalesce(p_reason, ''), 300), created_by = auth.jwt() ->> 'email'
    where id = p_id and org_id = org and status = 'requested';
  if not found then raise exception 'Request already handled'; end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['tr_payments()','tr_decide_payment(uuid, boolean, text, text, uuid)','member_withdraw(numeric, text)',
    'member_withdrawals()','tr_forward(uuid, boolean, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== stage 9 =====
-- Run once, after treasurer-8.sql. Expense receipt attachments (private, cannot be replaced or deleted).
alter table public.money_requests add column if not exists file text not null default '';
insert into storage.buckets (id, name, public, file_size_limit)
values ('receipts', 'receipts', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;
drop policy if exists "receipts read" on storage.objects;
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = public.treasurer_org()::text
    or ((storage.foldername(name))[1] = public.my_org()::text and public.is_admin())));
drop policy if exists "receipts add" on storage.objects;
create policy "receipts add" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.treasurer_org()::text);

create or replace function public.tr_attach(p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  if p_path is null or p_path not like org::text || '/%' then raise exception 'Invalid file'; end if;
  update public.money_requests set file = p_path where id = p_id and org_id = org and kind = 'expense' and file = '';
  if not found then raise exception 'This expense already has a receipt'; end if;
end $$;
revoke all on function public.tr_attach(uuid, text) from public, anon;
grant execute on function public.tr_attach(uuid, text) to authenticated;

-- ===== stage 10 =====
-- Run once, after treasurer-9.sql. Savings targets and in-app repayment reminders.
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

-- ===== stage 11 =====
-- Run once, after treasurer-10.sql. Member figure lock, approved corrections, login history, fine categories.
alter table public.fines drop constraint if exists fines_category_check;

create or replace function public.lock_member_money() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and (
    (coalesce(old.loan, 0) <> 0 and new.loan is distinct from old.loan)
    or (coalesce(old."depositDed", 0) <> 0 and new."depositDed" is distinct from old."depositDed")
    or (coalesce(old."interestDed", 0) <> 0 and new."interestDed" is distinct from old."interestDed")
    or exists (select 1 from generate_series(1, 12) i where coalesce(old.months[i], 0) <> 0 and new.months[i] is distinct from old.months[i])
    or exists (select 1 from jsonb_each(coalesce(old.years, '{}')) y, jsonb_array_elements_text(y.value) with ordinality e(v, i)
      where coalesce(e.v::numeric, 0) <> 0 and (new.years -> y.key ->> (e.i::int - 1))::numeric is distinct from e.v::numeric))
  then raise exception 'Saved money figures are locked. Ask the Treasurer to submit a correction.'; end if;
  return new;
end $$;
drop trigger if exists lock_money on public.members;
create trigger lock_money before update on public.members for each row execute function public.lock_member_money();

create table if not exists public.adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  type text not null check (type in ('reversal','correction')), target uuid not null, title text not null,
  field text not null default '', yr int, mo int, value numeric, reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','applied')),
  created_by text not null, decided_by text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.login_log (user_id uuid not null, at timestamptz not null default now(), device text not null default '');
alter table public.adjustments enable row level security;
alter table public.login_log enable row level security;
revoke all on public.adjustments, public.login_log from anon, authenticated;
drop trigger if exists audit on public.adjustments;
create trigger audit after insert or update on public.adjustments for each row execute function public.write_audit();

create or replace function public.my_logins(p_device text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_device <> '' then insert into public.login_log (user_id, device) values (auth.uid(), left(p_device, 200)); end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]') from
    (select * from public.login_log where user_id = auth.uid() order by at desc limit 20) x);
end $$;

create or replace function public.tr_adjust(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); t uuid := (p ->> 'target')::uuid; name text;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Give a reason'; end if;
  if p ->> 'type' = 'reversal' then
    select member || ' · ' || amount || ' · ' || ref into name from (select * from public.contributions where org_id = org
      union all select * from public.other_receipts where org_id = org) x where id = t and not reversed and reverses is null;
  else
    select m.name into name from public.members m where id = t and org_id = org;
    if coalesce((p ->> 'value')::numeric, -1) < 0 or coalesce(p ->> 'field', '') not in ('month','depositDed','interestDed','loan')
      or (p ->> 'field' = 'month' and (coalesce((p ->> 'mo')::int, 0) not between 1 and 12
        or coalesce((p ->> 'yr')::int, 0) not between 2026 and 2100)) then raise exception 'Check the correction'; end if;
  end if;
  if name is null then raise exception 'Record not found'; end if;
  if exists (select 1 from public.adjustments where org_id = org and target = t and type = 'reversal' and status in ('pending','approved'))
    then raise exception 'This entry already has a request'; end if;
  insert into public.adjustments (org_id, type, target, title, field, yr, mo, value, reason, created_by)
  values (org, p ->> 'type', t, name, coalesce(p ->> 'field', ''), (p ->> 'yr')::int, (p ->> 'mo')::int,
    (p ->> 'value')::numeric, left(p ->> 'reason', 200), auth.jwt() ->> 'email');
end $$;

create or replace function public.chair_adjust(p_id uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.adjustments; arr jsonb;
begin
  if public.my_org() is null or not public.is_admin() then raise exception 'Chairman only'; end if;
  update public.adjustments set status = case when not p_ok then 'rejected' when type = 'correction' then 'applied' else 'approved' end,
    decided_by = auth.jwt() ->> 'email'
    where id = p_id and org_id = public.my_org() and status = 'pending' and lower(created_by) <> lower(auth.jwt() ->> 'email')
    returning * into a;
  if a.id is null then raise exception 'Not waiting for your approval'; end if;
  if not p_ok or a.type = 'reversal' then return; end if;
  if a.field = 'loan' then update public.members set loan = a.value where id = a.target and org_id = a.org_id;
  elsif a.field = 'depositDed' then update public.members set "depositDed" = a.value where id = a.target and org_id = a.org_id;
  elsif a.field = 'interestDed' then update public.members set "interestDed" = a.value where id = a.target and org_id = a.org_id;
  elsif a.yr = 2026 then update public.members set months[a.mo] = a.value where id = a.target and org_id = a.org_id;
  else
    select coalesce(years -> a.yr::text, '[0,0,0,0,0,0,0,0,0,0,0,0]') into arr from public.members where id = a.target;
    update public.members set years = jsonb_set(coalesce(years, '{}'), array[a.yr::text],
      jsonb_set(arr, array[(a.mo - 1)::text], to_jsonb(a.value))) where id = a.target and org_id = a.org_id;
  end if;
end $$;

create or replace function public.tr_apply_reversal(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.adjustments;
begin
  update public.adjustments set status = 'applied' where id = p_id and org_id = public.treasurer_org()
    and type = 'reversal' and status = 'approved' returning * into a;
  if a.id is null then raise exception 'Not approved'; end if;
  perform public.tr_reverse(a.target, a.reason);
end $$;

create or replace function public.adjustment_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]') from public.adjustments a
  where a.org_id = public.treasurer_org() or (a.org_id = public.my_org() and public.is_admin() and a.status = 'pending');
$$;

revoke execute on function public.tr_reverse(uuid, text) from authenticated;
do $$ declare f text; begin
  foreach f in array array['my_logins(text)','tr_adjust(jsonb)','chair_adjust(uuid, boolean)','tr_apply_reversal(uuid)','adjustment_list()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
commit;

-- ===== stage 12: daily reminders =====
-- Run once, after treasurer-11.sql. Daily in-app loan reminders (needs the pg_cron extension).
create extension if not exists pg_cron;
create or replace function public.auto_reminders() returns void
language sql security definer set search_path = '' as $$
  insert into public.member_reminders (member_id, org_id, message)
  select x.member_id, x.org_id, 'Reminder: KES ' || round(sum(x.due), 2) || ' of your loan repayment is overdue.'
  from (select l.member_id, l.org_id, least(l.total, case when c.n = l.months then l.total else c.n * l.installment end) - l.paid as due
    from public.loan_accounts l cross join lateral (select count(*) n from generate_series(1, l.months) g
      where l.disbursed_on + make_interval(months => g) < (now() at time zone 'Africa/Nairobi')::date) c
    where l.status = 'disbursed') x
  join public.members m on m.id = x.member_id and m.org_id = x.org_id
  where x.due > 0 and not exists (select 1 from public.member_reminders r
    where r.member_id = x.member_id and r.created_at > now() - interval '7 days')
  group by x.member_id, x.org_id;
$$;
revoke all on function public.auto_reminders() from public, anon, authenticated;
select cron.schedule('loan-reminders', '0 6 * * *', 'select public.auto_reminders()');
