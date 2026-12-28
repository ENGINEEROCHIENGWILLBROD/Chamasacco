-- Run once, after treasurer-1.sql. Loan settings, loans and repayments.
begin;
create table if not exists public.group_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  rate numeric not null check (rate between 0 and 100),
  period text not null check (period in ('month','year')),
  method text not null check (method in ('flat','reducing')),
  guarantors int not null check (guarantors between 0 and 10),
  created_at timestamptz not null default now()
);
create table if not exists public.loan_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  application_id uuid unique, member_id uuid not null, member text not null,
  principal numeric not null check (principal > 0), months int not null check (months between 1 and 36),
  rate numeric not null, period text not null, method text not null,
  installment numeric not null, total numeric not null, paid numeric not null default 0,
  guarantors uuid[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected','disbursed','cleared')),
  created_by text not null default '', decided_by text not null default '',
  disbursed_on date, pay_ref text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.loan_repayments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  loan_id uuid not null references public.loan_accounts(id) on delete cascade,
  member text not null, amount numeric not null, date date not null,
  method text not null default '', pay_ref text not null default '',
  ref text not null default 'SR-' || lpad(nextval('public.receipt_no')::text, 6, '0'),
  reverses uuid references public.loan_repayments(id) on delete cascade, reversed boolean not null default false,
  recorded_by text not null default coalesce(auth.jwt() ->> 'email', ''), created_at timestamptz not null default now()
);
create unique index if not exists repayment_pay_ref on public.loan_repayments (org_id, upper(pay_ref))
  where pay_ref <> '' and reverses is null and not reversed;
do $$ declare t text; begin
  foreach t in array array['group_settings','loan_accounts','loan_repayments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t);
  end loop;
end $$;

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if r ->> 'org_id' is not null then
    insert into public.audit_log (org_id, actor, action, area, item)
    values ((r ->> 'org_id')::uuid, coalesce(auth.jwt() ->> 'email', 'system'),
      case tg_op when 'INSERT' then 'Added' when 'UPDATE' then 'Changed' else 'Deleted' end, tg_table_name,
      coalesce(r ->> 'title', r ->> 'name', concat_ws(' ', r ->> 'ref', r ->> 'member', r ->> 'amount',
        r ->> 'principal', r ->> 'status', 'rate ' || (r ->> 'rate'), 'guarantors ' || (r ->> 'guarantors'))));
  end if;
  return null;
end $$;
drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated using (
  (org_id = public.secretary_org() and area in ('members','minutes','records','events','elections'))
  or (org_id = public.my_org() and public.is_admin())
  or (org_id = public.treasurer_org() and area in ('contributions','other_receipts','group_settings','loan_accounts','loan_repayments')));

create or replace function public.tr_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  insert into public.group_settings (org_id, rate, period, method, guarantors)
  values (org, (p ->> 'rate')::numeric, p ->> 'period', p ->> 'method', (p ->> 'guarantors')::int)
  on conflict (org_id) do update set rate = excluded.rate, period = excluded.period,
    method = excluded.method, guarantors = excluded.guarantors;
end $$;

create or replace function public.tr_new_loan(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); s public.group_settings; m public.members; a public.loan_applications;
  g uuid[]; amt numeric; n int; r numeric; inst numeric; tot numeric;
begin
  if org is null then raise exception 'Not allowed'; end if;
  select * into s from public.group_settings where org_id = org;
  if s.org_id is null then raise exception 'Set the loan rules in Settings first'; end if;
  amt := round((p ->> 'amount')::numeric, 2); n := (p ->> 'months')::int;
  select * into m from public.members where id = (p ->> 'member_id')::uuid and org_id = org and status <> 'left';
  if m.id is null or amt is null or amt <= 0 or n is null or n not between 1 and 36 then raise exception 'Check the member, amount and months'; end if;
  select coalesce(array_agg(distinct x.id), '{}') into g from jsonb_array_elements_text(p -> 'guarantors') e
    join public.members x on x.id = e.value::uuid and x.org_id = org and x.status <> 'left' and x.id <> m.id;
  if cardinality(g) < s.guarantors then raise exception '% different guarantors are needed', s.guarantors; end if;
  if nullif(p ->> 'application_id', '') is not null then
    select * into a from public.loan_applications where id = (p ->> 'application_id')::uuid and org_id = org
      and member_id = m.id and status = 'approved';
    if a.id is null or amt > a.approved_amount then raise exception 'Amount is above what the Chairman approved'; end if;
  end if;
  r := s.rate / 100 / case when s.period = 'year' then 12 else 1 end;
  if s.method = 'flat' or r = 0 then
    tot := round(amt + amt * r * n, 2); inst := round(tot / n, 2);
  else
    inst := round(amt * r / (1 - power(1 + r, -n)), 2); tot := inst * n;
  end if;
  insert into public.loan_accounts (org_id, application_id, member_id, member, principal, months, rate, period,
    method, installment, total, guarantors, status, created_by)
  values (org, a.id, m.id, m.name, amt, n, s.rate, s.period, s.method, inst, tot, g,
    case when a.id is null then 'pending' else 'approved' end, auth.jwt() ->> 'email');
end $$;

create or replace function public.chair_loan(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_org() is null or not public.is_admin() then raise exception 'Chairman only'; end if;
  update public.loan_accounts set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.jwt() ->> 'email'
  where id = p_id and org_id = public.my_org() and status = 'pending'
    and lower(created_by) <> lower(auth.jwt() ->> 'email');
  if not found then raise exception 'This loan is not waiting for your approval'; end if;
end $$;

create or replace function public.chair_pending_loans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(l) order by created_at), '[]') from public.loan_accounts l
  where l.org_id = public.my_org() and public.is_admin() and l.status = 'pending';
$$;

create or replace function public.tr_disburse(p_id uuid, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); l public.loan_accounts;
  today date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if org is null then raise exception 'Not allowed'; end if;
  update public.loan_accounts set status = 'disbursed', disbursed_on = today, pay_ref = upper(trim(coalesce(p_ref, '')))
    where id = p_id and org_id = org and status = 'approved' returning * into l;
  if l.id is null then raise exception 'This loan is not approved'; end if;
  insert into public.loans (org_id, member_id, member, amount, date, note)
    values (org, l.member_id, l.member, l.principal, today, 'Disbursed by Treasurer');
  update public.members set loan = loan + l.total where id = l.member_id and org_id = org;
end $$;

create or replace function public.tr_repay(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); l public.loan_accounts; amt numeric := round((p ->> 'amount')::numeric, 2);
  d date := (p ->> 'date')::date; out_ref text;
begin
  if org is null then raise exception 'Not allowed'; end if;
  select * into l from public.loan_accounts where id = (p ->> 'loan_id')::uuid and org_id = org and status = 'disbursed' for update;
  if l.id is null then raise exception 'Loan not found'; end if;
  if amt is null or amt <= 0 or amt > l.total - l.paid then raise exception 'Amount must be between 1 and the balance'; end if;
  if d is null or d > (now() at time zone 'Africa/Nairobi')::date then raise exception 'The date cannot be in the future'; end if;
  insert into public.loan_repayments (org_id, loan_id, member, amount, date, method, pay_ref)
    values (org, l.id, l.member, amt, d, coalesce(p ->> 'method', ''), upper(trim(coalesce(p ->> 'pay_ref', ''))))
    returning ref into out_ref;
  update public.loan_accounts set paid = paid + amt,
    status = case when paid + amt >= total then 'cleared' else 'disbursed' end where id = l.id;
  update public.members set loan = greatest(0, loan - amt) where id = l.member_id and org_id = org;
  return out_ref;
end $$;

create or replace function public.tr_reverse_repayment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); x public.loan_repayments; mid uuid;
begin
  if org is null then raise exception 'Not allowed'; end if;
  update public.loan_repayments set reversed = true
    where id = p_id and org_id = org and reverses is null and not reversed returning * into x;
  if x.id is null then raise exception 'Payment not found or already reversed'; end if;
  insert into public.loan_repayments (org_id, loan_id, member, amount, date, method, reverses)
    values (org, x.loan_id, x.member, -x.amount, x.date, x.method, x.id);
  update public.loan_accounts set paid = paid - x.amount, status = 'disbursed' where id = x.loan_id returning member_id into mid;
  update public.members set loan = loan + x.amount where id = mid and org_id = org;
end $$;

create or replace function public.tr_loans() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); s public.group_settings;
begin
  if org is null then raise exception 'Not allowed'; end if;
  select * into s from public.group_settings where org_id = org;
  return jsonb_build_object('settings', (select to_jsonb(g) from public.group_settings g where g.org_id = org),
    'loans', (select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at desc), '[]') from public.loan_accounts l where l.org_id = org),
    'payments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from public.loan_repayments x where x.org_id = org),
    'applications', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.loan_applications a
      where a.org_id = org and a.status = 'approved' and a.decided_at >= s.created_at
        and not exists (select 1 from public.loan_accounts l where l.application_id = a.id)));
end $$;

do $$ declare f text; begin
  foreach f in array array['tr_save_settings(jsonb)','tr_new_loan(jsonb)','chair_loan(uuid, boolean)','chair_pending_loans()',
    'tr_disburse(uuid, text)','tr_repay(jsonb)','tr_reverse_repayment(uuid)','tr_loans()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
commit;
