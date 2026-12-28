-- Run once, after treasurer-4.sql. Money records cannot be edited or deleted from the app.
begin;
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
commit;
