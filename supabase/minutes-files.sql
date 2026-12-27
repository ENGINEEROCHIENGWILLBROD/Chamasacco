-- Run once in the Supabase SQL Editor, after documents.sql. One attached file per set of minutes.
alter table public.minutes add column if not exists path text
  check (path is null or path like org_id::text || '/%');
