-- Run once, after treasurer-3.sql. Cashbook, bank and M-Pesa, reconciliation.
begin;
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
commit;
