-- Run once, after treasurer-all-in-one.sql.
begin;
grant usage on sequence public.receipt_no to authenticated;

-- Where a group has a Treasurer, only the Treasurer confirms member payments,
-- so every payment reaches the receipts, cashbook and loan balance.
create or replace function public.treasurer_confirms() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'confirmed' and old.status = 'pending' and new.purpose <> 'issue' and public.my_org() = new.org_id
    and exists (select 1 from public.app_admins a where a.org_id = new.org_id and lower(a.role) = 'treasurer'
      and not a.suspended and a.revoked_at is null)
  then raise exception 'The Treasurer confirms payments for this group'; end if;
  return new;
end $$;
drop trigger if exists treasurer_confirms on public.member_payments;
create trigger treasurer_confirms before update on public.member_payments
  for each row execute function public.treasurer_confirms();

-- Member messages sent to the Treasurer.
create or replace function public.tr_messages() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'message', r.message, 'member', m.name)), '[]')
  from public.member_requests r join public.members m on m.id = r.member_id and m.org_id = r.org_id
  where r.org_id = public.treasurer_org() and r.status = 'open' and r.kind in ('treasurer','discrepancy');
$$;
create or replace function public.tr_reply(p_id uuid, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if length(trim(coalesce(p_reply, ''))) < 2 then raise exception 'Write a reply'; end if;
  update public.member_requests set reply = left(trim(p_reply), 1000), status = 'closed'
    where id = p_id and org_id = public.treasurer_org() and status = 'open' and kind in ('treasurer','discrepancy');
  if not found then raise exception 'Message already answered'; end if;
end $$;
revoke all on function public.tr_messages(), public.tr_reply(uuid, text) from public, anon;
grant execute on function public.tr_messages(), public.tr_reply(uuid, text) to authenticated;

-- The Treasurer can see corrections in the audit log.
drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated using (
  (org_id = public.secretary_org() and area in ('members','minutes','records','events','elections'))
  or (org_id = public.my_org() and public.is_admin())
  or (org_id = public.treasurer_org() and area in ('contributions','other_receipts','group_settings','loan_accounts','loan_repayments','money_requests','cash_entries','cash_marks','fines','adjustments')));
commit;
