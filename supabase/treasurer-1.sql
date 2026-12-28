-- Run once, after attendance.sql. Treasurer portal, stage 1.
begin;
create or replace function public.treasurer_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.org_id from public.app_admins a join public.organizations o on o.id = a.org_id
  where lower(a.email) = lower(auth.jwt() ->> 'email') and lower(a.role) = 'treasurer'
    and not a.must_change_password and not a.suspended and a.revoked_at is null and o.status = 'active'
    and (o.is_founder or o.sub_expiry is null or o.sub_expiry >= current_date)
    and not public.is_locked()
    and not (select maintenance from public.platform_settings where id = 1);
$$;

create sequence if not exists public.receipt_no;
alter table public.contributions drop constraint if exists contributions_amount_check;
alter table public.contributions
  add column if not exists ref text not null default 'SR-' || lpad(nextval('public.receipt_no')::text, 6, '0'),
  add column if not exists category text not null default 'Monthly',
  add column if not exists method text not null default '',
  add column if not exists pay_ref text not null default '',
  add column if not exists recorded_by text not null default coalesce(auth.jwt() ->> 'email', ''),
  add column if not exists reverses uuid references public.contributions(id) on delete cascade,
  add column if not exists reversed boolean not null default false;
alter table public.contributions drop constraint if exists contribution_sign;
alter table public.contributions add constraint contribution_sign check (amount >= 0 or reverses is not null);
create unique index if not exists contribution_ref on public.contributions (ref);
create unique index if not exists contribution_pay_ref on public.contributions (org_id, upper(pay_ref))
  where pay_ref <> '' and reverses is null and not reversed;

-- Registration, welfare and development money. Kept apart so it does not count as member savings.
create table if not exists public.other_receipts (like public.contributions including defaults including constraints including indexes);
alter table public.other_receipts drop constraint if exists other_receipts_org;
alter table public.other_receipts add constraint other_receipts_org
  foreign key (org_id) references public.organizations(id) on delete cascade;
alter table public.other_receipts enable row level security;
revoke all on public.other_receipts from anon, authenticated;

create or replace function public.tr_record(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); m public.members; amt numeric := round((p ->> 'amount')::numeric, 2);
  d date := (p ->> 'date')::date; cat text := p ->> 'category'; code text := upper(trim(coalesce(p ->> 'pay_ref', ''))); t text; out_ref text;
begin
  if org is null then raise exception 'Not allowed'; end if;
  select * into m from public.members where id = (p ->> 'member_id')::uuid and org_id = org;
  if m.id is null then raise exception 'Member not found'; end if;
  if amt is null or amt <= 0 or amt > 100000000 then raise exception 'Enter a valid amount'; end if;
  if d is null or d > (now() at time zone 'Africa/Nairobi')::date then raise exception 'The date cannot be in the future'; end if;
  t := case when cat in ('Monthly','Special') then 'contributions'
            when cat in ('Development','Welfare','Registration fee') then 'other_receipts' end;
  if t is null then raise exception 'Unknown category'; end if;
  perform pg_advisory_xact_lock(hashtext(org::text));
  if code <> '' and exists (select 1 from (select org_id, pay_ref, reversed, reverses from public.contributions
      union all select org_id, pay_ref, reversed, reverses from public.other_receipts) x
      where x.org_id = org and upper(x.pay_ref) = code and x.reverses is null and not x.reversed)
    then raise exception 'This payment reference is already recorded'; end if;
  execute format('insert into public.%I (org_id, member_id, member, amount, date, note, category, method, pay_ref)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning ref', t)
  into out_ref using org, m.id, m.name, amt, d, left(coalesce(p ->> 'note', ''), 300), cat, coalesce(p ->> 'method', ''), code;
  return out_ref;
end $$;

-- Mistakes are never edited or deleted: a matching negative entry is added.
create or replace function public.tr_reverse(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); t text; n int;
begin
  if org is null then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  foreach t in array array['contributions','other_receipts'] loop
    execute format('with o as (update public.%1$I set reversed = true
        where id = $1 and org_id = $2 and reverses is null and not reversed returning *)
      insert into public.%1$I (org_id, member_id, member, amount, date, note, category, method, reverses)
      select org_id, member_id, member, -amount, date, $3, category, method, id from o', t)
    using p_id, org, left('Reversal: ' || trim(p_reason), 300);
    get diagnostics n = row_count;
    if n > 0 then return; end if;
  end loop;
  raise exception 'Entry not found or already reversed';
end $$;

create or replace function public.tr_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare org uuid := public.treasurer_org(); today date := (now() at time zone 'Africa/Nairobi')::date;
  yr int; mo int; res jsonb;
begin
  if org is null then raise exception 'Not allowed'; end if;
  yr := extract(year from today); mo := extract(month from today);
  select jsonb_build_object(
    'expected', o.contrib_amount, 'due_day', o.contrib_day,
    'loans_issued', (select coalesce(sum(amount), 0) from public.loans where org_id = org),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'no', m.member_no, 'name', m.name, 'status', m.status,
        'loan', m.loan,
        'savings', greatest(0, (select coalesce(sum(x), 0) from (select unnest(m.months) x union all
            select e.v::numeric from jsonb_each(m.years) y, jsonb_array_elements_text(y.value) e(v)) g)
            - m."depositDed" - m."interestDed")
          + (select coalesce(sum(amount), 0) from public.contributions c where c.member_id = m.id and c.org_id = org),
        'this_month', coalesce(case when yr = 2026 then m.months[mo] else (m.years -> yr::text ->> (mo - 1))::numeric end, 0)
          + (select coalesce(sum(amount), 0) from public.contributions c where c.member_id = m.id and c.org_id = org
              and date_trunc('month', c.date) = date_trunc('month', today))) order by m.member_no), '[]')
      from public.members m where m.org_id = org),
    'entries', (select coalesce(jsonb_agg(to_jsonb(x) - 'org_id' order by x.date desc, x.created_at desc), '[]')
      from (select * from public.contributions where org_id = org
            union all select * from public.other_receipts where org_id = org) x)
  ) into res from public.organizations o where o.id = org;
  return res;
end $$;
revoke all on function public.treasurer_org(), public.tr_record(jsonb), public.tr_reverse(uuid, text), public.tr_data() from public, anon;
grant execute on function public.treasurer_org(), public.tr_record(jsonb), public.tr_reverse(uuid, text), public.tr_data() to authenticated;

-- Show the reference in the audit log for money entries.
create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if r ->> 'org_id' is not null then
    insert into public.audit_log (org_id, actor, action, area, item)
    values ((r ->> 'org_id')::uuid, coalesce(auth.jwt() ->> 'email', 'system'),
      case tg_op when 'INSERT' then 'Added' when 'UPDATE' then 'Changed' else 'Deleted' end,
      tg_table_name, coalesce(r ->> 'title', r ->> 'name', (r ->> 'ref') || ' ' || (r ->> 'member') || ' ' || (r ->> 'amount'), ''));
  end if;
  return null;
end $$;

-- Audit log: the Secretary must not see money entries.
drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated using (
  (org_id = public.secretary_org() and area not in ('contributions','other_receipts'))
  or (org_id = public.my_org() and public.is_admin()) or org_id = public.treasurer_org() and area in ('contributions','other_receipts'));
drop trigger if exists audit on public.contributions;
create trigger audit after insert or update or delete on public.contributions for each row execute function public.write_audit();
drop trigger if exists audit on public.other_receipts;
create trigger audit after insert or update or delete on public.other_receipts for each row execute function public.write_audit();
commit;
