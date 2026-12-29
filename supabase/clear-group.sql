-- Super Admin "Clear Group Data". Run once in the Supabase SQL Editor, after all the other files. Safe to run again.
begin;

create or replace function public.super_clear_org(p_org uuid, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; ids uuid[]; emails text[]; files jsonb; n_members int := 0;
begin
  if not exists (select 1 from public.app_admins a where lower(a.email) = lower(auth.jwt() ->> 'email')
      and a.role = 'super_admin' and a.revoked_at is null and not coalesce(a.suspended, false))
    then raise exception 'Only the Super Admin can do this'; end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid()
      and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password))
    then raise exception 'Wrong password. Nothing was erased.'; end if;
  if not exists (select 1 from public.organizations where id = p_org)
    then raise exception 'Group not found'; end if;

  -- Leaders other than the chairman
  select coalesce(array_agg(lower(a.email)), '{}') into emails from public.app_admins a
    where a.org_id = p_org and lower(a.role) not in ('chairman', 'super_admin');
  -- Their logins and every member login of this group, never the chairman or super admin
  select coalesce(array_agg(u.id), '{}') into ids from auth.users u
    where (lower(u.email) = any(emails)
        or u.id in (select l.user_id from public.member_logins l join public.members m on m.id = l.member_id where m.org_id = p_org))
      and not exists (select 1 from public.app_admins a where lower(a.email) = lower(u.email)
        and lower(a.role) in ('chairman', 'super_admin'));

  select coalesce(jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name)), '[]') into files
    from storage.objects o where o.bucket_id in ('records', 'receipts') and o.name like p_org::text || '/%';
  select count(*) into n_members from public.members where org_id = p_org;

  -- Children first; audit_log last because deleting writes to it
  foreach t in array array['fine_payments','fines','loan_repayments','loan_accounts','loan_applications',
    'member_payments','member_requests','money_requests','adjustments','cash_marks','cash_entries',
    'savings_targets','member_reminders','contributions','other_receipts','loans','transactions',
    'announcements','meetings','minutes','records','events','elections','group_settings',
    'members','member_counters','audit_log'] loop
    if exists (select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = 'org_id') then
      execute format('delete from public.%I where org_id = $1', t) using p_org;
    end if;
  end loop;

  delete from public.app_admins where org_id = p_org and lower(email) = any(emails);
  delete from auth.users where id = any(ids);
  return jsonb_build_object('members', n_members, 'logins', cardinality(ids), 'files', files);
end $$;
revoke all on function public.super_clear_org(uuid, text) from public, anon;
grant execute on function public.super_clear_org(uuid, text) to authenticated;

-- Lets the Super Admin remove a cleared group's uploaded files
create or replace function public.is_super_login() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where lower(a.email) = lower(auth.jwt() ->> 'email')
    and a.role = 'super_admin' and a.revoked_at is null and not coalesce(a.suspended, false));
$$;
drop policy if exists "super clear read" on storage.objects;
create policy "super clear read" on storage.objects for select to authenticated
  using (bucket_id in ('records', 'receipts') and public.is_super_login());
drop policy if exists "super clear delete" on storage.objects;
create policy "super clear delete" on storage.objects for delete to authenticated
  using (bucket_id in ('records', 'receipts') and public.is_super_login());
commit;
