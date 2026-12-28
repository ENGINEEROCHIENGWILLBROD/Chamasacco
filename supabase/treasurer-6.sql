-- Run once, after treasurer-5.sql. Fines and penalties.
begin;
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
commit;
