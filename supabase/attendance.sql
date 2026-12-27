-- Run once in the Supabase SQL Editor, after member-status.sql.
-- Blocks sign-in for members marked Left, and adds meeting attendance.
begin;
create or replace function public.sync_member_access() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mid uuid; left_group boolean; uid uuid;
begin
  if tg_table_name = 'members' then mid := new.id; else mid := new.member_id; end if;
  select m.status = 'left' into left_group from public.members m where m.id = mid;
  for uid in select l.user_id from public.member_logins l join auth.users u on u.id = l.user_id
    where l.member_id = mid
      and not exists (select 1 from public.app_admins a where lower(a.email) = lower(u.email))
  loop
    update auth.users set banned_until = case when left_group then timestamptz '2999-01-01' end where id = uid;
    if left_group then delete from auth.sessions where user_id = uid; end if;
  end loop;
  return null;
end $$;
drop trigger if exists member_access on public.members;
create trigger member_access after update of status on public.members
  for each row when (old.status is distinct from new.status) execute function public.sync_member_access();
drop trigger if exists login_access on public.member_logins;
create trigger login_access after insert on public.member_logins
  for each row execute function public.sync_member_access();
-- Members already marked Left
update auth.users u set banned_until = timestamptz '2999-01-01'
  from public.member_logins l join public.members m on m.id = l.member_id
  where u.id = l.user_id and m.status = 'left'
    and not exists (select 1 from public.app_admins a where lower(a.email) = lower(u.email));

create table if not exists public.attendance (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  status text not null check (status in ('present','absent','apology')),
  primary key (meeting_id, member_id)
);
alter table public.attendance enable row level security;
revoke all on public.attendance from anon, authenticated;
grant select on public.attendance to authenticated;
drop policy if exists "read" on public.attendance;
create policy "read" on public.attendance for select to authenticated
  using (exists (select 1 from public.meetings x where x.id = attendance.meeting_id
    and (x.org_id = public.secretary_org() or (x.org_id = public.my_org() and public.is_admin()))));

create or replace function public.sec_save_attendance(p_meeting uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.secretary_org();
begin
  if org is null or not exists (select 1 from public.meetings where id = p_meeting and org_id = org)
    then raise exception 'Not allowed'; end if;
  insert into public.attendance (meeting_id, member_id, status)
  select p_meeting, m.id, e.value from jsonb_each_text(p) e
    join public.members m on m.id = e.key::uuid and m.org_id = org
  on conflict (meeting_id, member_id) do update set status = excluded.status;
end $$;
revoke all on function public.sec_save_attendance(uuid, jsonb) from public, anon;
grant execute on function public.sec_save_attendance(uuid, jsonb) to authenticated;
commit;
