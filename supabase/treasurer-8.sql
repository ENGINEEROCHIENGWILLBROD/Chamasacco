-- Run once, after treasurer-7.sql. Treasurer confirms member payments; members request withdrawals.
begin;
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
commit;
