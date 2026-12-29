-- Run once in the Supabase SQL Editor, AFTER all the other files. Safe to run again.
-- Gives the Chairman, Secretary and Treasurer their own membership, and stops anyone deciding their own money.
-- No records are deleted or moved, apart from login links (see link_leader_membership).
begin;

-- The member record of whoever is signed in (null if not linked).
create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select member_id from public.member_logins where user_id = auth.uid();
$$;

-- Is this member the holder of this leadership role?
create or replace function public.member_is_officer(p_member uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_logins l
    join auth.users u on u.id = l.user_id
    join public.app_admins a on lower(a.email) = lower(u.email)
    join public.members m on m.id = l.member_id and m.org_id = a.org_id
    where l.member_id = p_member and lower(a.role) = p_role and a.revoked_at is null and not coalesce(a.suspended, false));
$$;

-- Link a leader's login to their EXISTING member record. SQL Editor only; the app cannot call it.
-- If that member had a separate member login, it stops opening the records (one person, one account).
create or replace function public.link_leader_membership(p_email text, p_member_no int) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.app_admins; uid uuid; m public.members; current_member uuid; other uuid;
begin
  select * into a from public.app_admins where lower(email) = lower(trim(p_email))
    and lower(role) in ('chairman','secretary','treasurer') and revoked_at is null;
  if a.email is null then raise exception 'No active Chairman, Secretary or Treasurer has that email'; end if;
  select id into uid from auth.users where lower(email) = lower(a.email);
  if uid is null then raise exception 'That leader has no login yet'; end if;
  select * into m from public.members where org_id = a.org_id and member_no = p_member_no;
  if m.id is null then raise exception 'No member with that number in the leader''s group'; end if;
  if m.status = 'left' then raise exception 'That member is marked Left'; end if;
  select member_id into current_member from public.member_logins where user_id = uid;
  if current_member = m.id then return 'Already linked: ' || m.name; end if;
  if current_member is not null then raise exception 'This leader is already linked to another member record'; end if;
  select user_id into other from public.member_logins where member_id = m.id;
  if other is not null then
    if exists (select 1 from auth.users u join public.app_admins x on lower(x.email) = lower(u.email) where u.id = other)
      then raise exception 'That member record belongs to another leader'; end if;
    delete from public.member_logins where user_id = other;
  end if;
  insert into public.member_logins (user_id, member_id) values (uid, m.id);
  return 'Linked ' || a.email || ' to member ' || p_member_no || ' ' || m.name;
end $$;
revoke all on function public.link_leader_membership(text, int) from public, anon, authenticated;
revoke all on function public.member_is_officer(uuid, text) from public, anon, authenticated;
revoke all on function public.my_member_id() from public, anon;
grant execute on function public.my_member_id() to authenticated;

-- Nobody can write their own money figures straight from the app.
create or replace function public.guard_own_direct() returns trigger
language plpgsql set search_path = '' as $$
declare mine uuid; hit boolean;
begin
  if current_user = 'authenticated' then
    mine := public.my_member_id();
    if mine is not null then
      if tg_table_name = 'members' then
        hit := old.id = mine and (tg_op = 'DELETE'
          or new.loan is distinct from old.loan
          or new."depositDed" is distinct from old."depositDed"
          or new."interestDed" is distinct from old."interestDed"
          or new.months is distinct from old.months
          or (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(coalesce(to_jsonb(new) -> 'years', '{}'))
                where exists (select 1 from jsonb_array_elements_text(value) v where v::numeric <> 0))
             is distinct from
             (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(coalesce(to_jsonb(old) -> 'years', '{}'))
                where exists (select 1 from jsonb_array_elements_text(value) v where v::numeric <> 0)));
      elsif tg_op = 'INSERT' then hit := new.member_id = mine;
      elsif tg_op = 'DELETE' then hit := old.member_id = mine;
      else hit := old.member_id = mine or new.member_id = mine;
      end if;
      if hit then raise exception 'You cannot record or change your own money. Another leader must do it.'; end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['contributions','loans','transactions'] loop
    execute format('drop trigger if exists own_money on public.%I', t);
    execute format('create trigger own_money before insert or update or delete on public.%I for each row execute function public.guard_own_direct()', t);
  end loop;
end $$;
drop trigger if exists own_money on public.members;
create trigger own_money before update or delete on public.members for each row execute function public.guard_own_direct();

-- Nobody can decide their own request, whichever screen or function is used.
create or replace function public.guard_own_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mine uuid := public.my_member_id(); hit boolean := false; msg text := 'You cannot approve or record your own transaction';
begin
  if tg_table_name = 'money_requests' and tg_op = 'INSERT' then
    -- The Treasurer's own withdrawal skips their own review and goes to the Chairman.
    if new.status = 'requested' and new.member_id = mine and public.treasurer_org() is not null then new.status := 'pending'; end if;
    return new;
  end if;
  if mine is null then return new; end if;
  if tg_table_name in ('member_payments','loan_applications') then
    hit := new.member_id = mine and new.status is distinct from old.status;
  elsif tg_table_name = 'money_requests' then
    hit := old.member_id = mine and old.status in ('requested','pending') and new.status is distinct from old.status;
  elsif tg_table_name = 'loan_accounts' then
    hit := old.member_id = mine and old.status = 'pending' and new.status is distinct from old.status;
  elsif tg_table_name = 'adjustments' then
    hit := old.status = 'pending' and new.status is distinct from old.status and (old.target = mine
      or exists (select 1 from public.contributions where id = old.target and member_id = mine)
      or exists (select 1 from public.other_receipts where id = old.target and member_id = mine));
  elsif tg_table_name in ('contributions','other_receipts') then
    hit := new.member_id = mine and new.reverses is null and public.treasurer_org() is not null;
  elsif tg_table_name = 'loan_repayments' then
    hit := new.reverses is null and exists (select 1 from public.loan_accounts where id = new.loan_id and member_id = mine);
  elsif tg_table_name = 'fines' then
    hit := old.member_id = mine and new.cancelled is distinct from old.cancelled;
  end if;
  if hit then raise exception '%', msg; end if;
  return new;
end $$;
do $$ declare r record; begin
  for r in select * from (values ('member_payments','update'), ('loan_applications','update'), ('money_requests','insert or update'),
      ('loan_accounts','update'), ('adjustments','update'), ('contributions','insert'), ('other_receipts','insert'),
      ('loan_repayments','insert'), ('fines','update')) v(t, ev) loop
    execute format('drop trigger if exists own_decision on public.%I', r.t);
    execute format('create trigger own_decision before %s on public.%I for each row execute function public.guard_own_decision()', r.ev, r.t);
  end loop;
end $$;

-- The Chairman may confirm the Treasurer's own payment; otherwise the Treasurer still confirms.
create or replace function public.treasurer_confirms() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'confirmed' and old.status = 'pending' and new.purpose <> 'issue' and public.my_org() = new.org_id
    and not public.member_is_officer(new.member_id, 'treasurer')
    and exists (select 1 from public.app_admins a where a.org_id = new.org_id and lower(a.role) = 'treasurer'
      and not a.suspended and a.revoked_at is null)
  then raise exception 'The Treasurer confirms payments for this group'; end if;
  return new;
end $$;

-- The Chairman's lists leave out the Chairman's own items (the Secretary decides those).
create or replace function public.chair_pending_money() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by created_at), '[]') from public.money_requests r
  where r.org_id = public.my_org() and public.is_admin() and r.status = 'pending'
    and r.member_id is distinct from coalesce(public.my_member_id(), '00000000-0000-0000-0000-000000000000');
$$;
create or replace function public.chair_pending_loans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(l) order by created_at), '[]') from public.loan_accounts l
  where l.org_id = public.my_org() and public.is_admin() and l.status = 'pending'
    and l.member_id is distinct from public.my_member_id();
$$;

-- Items that another leader must decide, because the usual approver is the person asking.
-- Secretary: the Chairman's own items. Chairman: the Treasurer's own payments.
create or replace function public.officer_can_decide(p_kind text, p_member uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_member is distinct from public.my_member_id() and (
    (p_org = public.secretary_org() and public.member_is_officer(p_member, 'chairman')
      and (p_kind <> 'payment' or not exists (select 1 from public.app_admins a where a.org_id = p_org
        and lower(a.role) = 'treasurer' and a.revoked_at is null and not coalesce(a.suspended, false))))
    or (p_kind = 'payment' and p_org = public.my_org() and public.is_admin() and public.member_is_officer(p_member, 'treasurer')));
$$;
revoke all on function public.officer_can_decide(text, uuid, uuid) from public, anon, authenticated;

create or replace function public.officer_queue() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
    select 'application' kind, a.id, m.name member, a.amount, a.months || ' months ' || a.purpose detail
      from public.loan_applications a join public.members m on m.id = a.member_id
      where a.status = 'pending' and public.officer_can_decide('application', a.member_id, a.org_id)
    union all select 'loan', l.id, l.member, l.principal, l.months || ' months, total ' || l.total
      from public.loan_accounts l where l.status = 'pending' and public.officer_can_decide('loan', l.member_id, l.org_id)
    union all select 'money', r.id, r.member, r.amount, r.kind || ' ' || r.note
      from public.money_requests r where r.status = 'pending' and public.officer_can_decide('money', r.member_id, r.org_id)
    union all select 'payment', p.id, m.name, p.amount, p.purpose || ' ' || coalesce(p.code, '') || ' ' || p.paid_on || ' ' || p.issue
      from public.member_payments p join public.members m on m.id = p.member_id
      where p.status = 'pending' and public.officer_can_decide('payment', p.member_id, p.org_id)
    union all select 'correction', j.id, j.title, j.value, j.type || ' ' || j.field || ': ' || j.reason
      from public.adjustments j where j.status = 'pending' and public.officer_can_decide('correction',
        coalesce((select member_id from public.contributions where id = j.target),
                 (select member_id from public.other_receipts where id = j.target), j.target), j.org_id)
  ) q;
$$;

create or replace function public.officer_decide(p_kind text, p_id uuid, p_ok boolean, p_remark text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare who text := auth.jwt() ->> 'email'; why text := left(trim(coalesce(p_remark, '')), 300);
  a public.loan_applications; l public.loan_accounts; r public.money_requests; p public.member_payments;
  j public.adjustments; m public.members; arr jsonb; mid uuid; t uuid;
  today date := (now() at time zone 'Africa/Nairobi')::date;
begin
  if p_ok is null then raise exception 'Choose approve or reject'; end if;
  if not p_ok and length(why) < 3 then raise exception 'Give a reason for rejecting'; end if;
  if p_kind = 'application' then
    select * into a from public.loan_applications where id = p_id and status = 'pending' for update;
    if a.id is null or not public.officer_can_decide(p_kind, a.member_id, a.org_id) then raise exception 'Not waiting for your approval'; end if;
    update public.loan_applications set status = case when p_ok then 'approved' else 'rejected' end,
      approved_amount = case when p_ok then a.amount end, decided_at = now() where id = a.id;
  elsif p_kind = 'loan' then
    select * into l from public.loan_accounts where id = p_id and status = 'pending' for update;
    if l.id is null or not public.officer_can_decide(p_kind, l.member_id, l.org_id) then raise exception 'Not waiting for your approval'; end if;
    update public.loan_accounts set status = case when p_ok then 'approved' else 'rejected' end, decided_by = who where id = l.id;
  elsif p_kind = 'money' then
    select * into r from public.money_requests where id = p_id and status = 'pending' for update;
    if r.id is null or not public.officer_can_decide(p_kind, r.member_id, r.org_id) then raise exception 'Not waiting for your approval'; end if;
    update public.money_requests set status = case when p_ok then 'approved' else 'rejected' end,
      decided_by = who, decided_at = now(), remark = why where id = r.id;
  elsif p_kind = 'payment' then
    select * into p from public.member_payments where id = p_id and status = 'pending' for update;
    if p.id is null or not public.officer_can_decide(p_kind, p.member_id, p.org_id) then raise exception 'Not waiting for your approval'; end if;
    update public.member_payments set status = case when p_ok then 'confirmed' else 'rejected' end,
      issue = case when p_ok then issue else why end where id = p.id;
    if not p_ok or p.purpose = 'issue' then return; end if;
    select * into m from public.members where id = p.member_id;
    if p.purpose = 'contribution' then
      insert into public.contributions (org_id, member_id, member, amount, date, note, method, pay_ref)
      values (p.org_id, m.id, m.name, p.amount, least(p.paid_on, today), 'M-Pesa ' || p.code, 'M-Pesa', upper(coalesce(p.code, '')));
    else
      select * into l from public.loan_accounts where member_id = m.id and org_id = p.org_id and status = 'disbursed'
        and total - paid >= p.amount order by disbursed_on limit 1 for update;
      if l.id is null then raise exception 'No running loan can take this repayment'; end if;
      insert into public.loan_repayments (org_id, loan_id, member, amount, date, method, pay_ref)
        values (p.org_id, l.id, m.name, p.amount, least(p.paid_on, today), 'M-Pesa', upper(coalesce(p.code, '')));
      update public.loan_accounts set paid = paid + p.amount,
        status = case when paid + p.amount >= total then 'cleared' else 'disbursed' end where id = l.id;
      update public.members set loan = greatest(0, loan - p.amount) where id = m.id;
    end if;
  elsif p_kind = 'correction' then
    select * into j from public.adjustments where id = p_id and status = 'pending' for update;
    t := j.target;
    mid := coalesce((select member_id from public.contributions where id = t),
                    (select member_id from public.other_receipts where id = t), t);
    if j.id is null or not public.officer_can_decide(p_kind, mid, j.org_id) then raise exception 'Not waiting for your approval'; end if;
    update public.adjustments set status = case when not p_ok then 'rejected' when j.type = 'correction' then 'applied' else 'approved' end,
      decided_by = who where id = j.id;
    if not p_ok or j.type = 'reversal' then return; end if;
    if j.field = 'loan' then update public.members set loan = j.value where id = t and org_id = j.org_id;
    elsif j.field = 'depositDed' then update public.members set "depositDed" = j.value where id = t and org_id = j.org_id;
    elsif j.field = 'interestDed' then update public.members set "interestDed" = j.value where id = t and org_id = j.org_id;
    elsif j.yr = 2026 then update public.members set months[j.mo] = j.value where id = t and org_id = j.org_id;
    else
      select coalesce(years -> j.yr::text, '[0,0,0,0,0,0,0,0,0,0,0,0]') into arr from public.members where id = t;
      update public.members set years = jsonb_set(coalesce(years, '{}'), array[j.yr::text],
        jsonb_set(arr, array[(j.mo - 1)::text], to_jsonb(j.value))) where id = t and org_id = j.org_id;
    end if;
  else raise exception 'Unknown item';
  end if;
end $$;
revoke all on function public.officer_queue(), public.officer_decide(text, uuid, boolean, text) from public, anon;
grant execute on function public.officer_queue(), public.officer_decide(text, uuid, boolean, text) to authenticated;
commit;

-- NEXT: link each leader (their login email, their member number). Run one line per leader:
-- select public.link_leader_membership('chairman@example.com', 1);
