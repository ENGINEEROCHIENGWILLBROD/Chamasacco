-- Run once, after treasurer-8.sql. Expense receipt attachments (private, cannot be replaced or deleted).
begin;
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
commit;
