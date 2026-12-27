-- Run once in the Supabase SQL Editor. Gives Secretaries no access to money records.
begin;
create or replace function public.secretary_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.org_id from public.app_admins a join public.organizations o on o.id = a.org_id
  where lower(a.email) = lower(auth.jwt() ->> 'email') and lower(a.role) = 'secretary'
    and not a.must_change_password and not a.suspended and a.revoked_at is null and o.status = 'active'
    and (o.is_founder or o.sub_expiry is null or o.sub_expiry >= current_date)
    and not public.is_locked()
    and not (select maintenance from public.platform_settings where id = 1);
$$;

alter table public.announcements alter column org_id set default coalesce(public.my_org(), public.secretary_org());
alter table public.meetings alter column org_id set default coalesce(public.my_org(), public.secretary_org());

drop policy if exists "secretary" on public.announcements;
create policy "secretary" on public.announcements for all to authenticated
  using (org_id = public.secretary_org()) with check (org_id = public.secretary_org());
drop policy if exists "secretary" on public.meetings;
create policy "secretary" on public.meetings for all to authenticated
  using (org_id = public.secretary_org()) with check (org_id = public.secretary_org());
drop policy if exists "secretary" on public.member_requests;
create policy "secretary" on public.member_requests for all to authenticated
  using (org_id = public.secretary_org()) with check (org_id = public.secretary_org());
drop policy if exists "secretary" on public.meeting_rsvps;
create policy "secretary" on public.meeting_rsvps for select to authenticated
  using (exists (select 1 from public.meetings x where x.id = meeting_rsvps.meeting_id and x.org_id = public.secretary_org()));

-- Members: only personal columns go out or in. There is no direct table access.
create or replace function public.sec_members() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'phone', phone, 'id_number', id_number,
    'area', area, 'kin', kin, 'kinPhone', "kinPhone", 'created_at', created_at) order by name), '[]')
  from public.members where org_id = public.secretary_org();
$$;

create or replace function public.sec_save_member(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid := public.secretary_org();
begin
  if org is null then raise exception 'Not allowed'; end if;
  if coalesce(trim(p ->> 'name'), '') = '' then raise exception 'Name is required'; end if;
  if p_id is null then
    insert into public.members (org_id, name, phone, id_number, area, kin, "kinPhone")
    values (org, trim(p ->> 'name'), coalesce(p ->> 'phone', ''), coalesce(p ->> 'id_number', ''),
      coalesce(p ->> 'area', ''), coalesce(p ->> 'kin', ''), coalesce(p ->> 'kinPhone', ''));
  else
    update public.members set name = trim(p ->> 'name'), phone = coalesce(p ->> 'phone', ''),
      id_number = coalesce(p ->> 'id_number', ''), area = coalesce(p ->> 'area', ''),
      kin = coalesce(p ->> 'kin', ''), "kinPhone" = coalesce(p ->> 'kinPhone', '')
    where id = p_id and org_id = org;
    if not found then raise exception 'Member not found'; end if;
  end if;
end $$;

revoke all on function public.secretary_org(), public.sec_members(), public.sec_save_member(uuid, jsonb) from public, anon;
grant execute on function public.secretary_org(), public.sec_members(), public.sec_save_member(uuid, jsonb) to authenticated;
commit;
