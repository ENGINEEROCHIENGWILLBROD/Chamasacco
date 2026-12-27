-- Run once in the Supabase SQL Editor, after minutes.sql. Documents and correspondence.
-- The Secretary adds and edits; the Chairman reads; members have no access.
begin;
create table if not exists public.records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.secretary_org() references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('document','in','out')),
  title text not null,
  party text not null default '', ref text not null default '',
  rec_date date not null,
  status text not null default '' check (status in ('','pending','replied','filed')),
  notes text not null default '',
  path text check (path is null or path like org_id::text || '/%'),
  created_at timestamptz not null default now()
);
alter table public.records enable row level security;
revoke all on public.records from anon, authenticated;
grant select, insert, update, delete on public.records to authenticated;

drop policy if exists "chairman read" on public.records;
create policy "chairman read" on public.records for select to authenticated
  using (org_id = public.my_org() and public.is_admin());
drop policy if exists "secretary" on public.records;
create policy "secretary" on public.records for all to authenticated
  using (org_id = public.secretary_org()) with check (org_id = public.secretary_org());

-- Private file store, 10 MB per file. Each group has its own folder.
insert into storage.buckets (id, name, public, file_size_limit)
values ('records', 'records', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "records read" on storage.objects;
create policy "records read" on storage.objects for select to authenticated
  using (bucket_id = 'records' and ((storage.foldername(name))[1] = public.secretary_org()::text
    or ((storage.foldername(name))[1] = public.my_org()::text and public.is_admin())));
drop policy if exists "records add" on storage.objects;
create policy "records add" on storage.objects for insert to authenticated
  with check (bucket_id = 'records' and (storage.foldername(name))[1] = public.secretary_org()::text);
drop policy if exists "records remove" on storage.objects;
create policy "records remove" on storage.objects for delete to authenticated
  using (bucket_id = 'records' and (storage.foldername(name))[1] = public.secretary_org()::text);
commit;
