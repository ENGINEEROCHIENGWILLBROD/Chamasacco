-- Run once, after leader-membership.sql. Lets the Chairman unlock leaders' membership from the Users page.
begin;
create or replace function public.chair_leaders() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('email', a.email, 'role', lower(a.role), 'name', a.full_name,
      'member', m.name, 'number', m.member_no) order by lower(a.role), a.full_name), '[]')
  from public.app_admins a
  left join auth.users u on lower(u.email) = lower(a.email)
  left join public.member_logins l on l.user_id = u.id
  left join public.members m on m.id = l.member_id
  where a.org_id = public.my_org() and lower(a.role) in ('chairman','secretary','treasurer')
    and a.revoked_at is null and not coalesce(a.suspended, false);
$$;

-- Finds the leader's member record by ID number and phone, or creates it, then links it.
-- A leader can be unlocked once; changing the link afterwards is done in the SQL Editor.
create or replace function public.chair_unlock_leader(p_email text, p_name text, p_id_number text, p_phone text, p_area text default '')
returns text language plpgsql security definer set search_path = '' as $$
declare org uuid := public.my_org(); a public.app_admins; m public.members;
  nm text := trim(coalesce(p_name, '')); idno text := trim(coalesce(p_id_number, ''));
  digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); tail text; result text;
begin
  if org is null then raise exception 'Chairman only'; end if;
  select * into a from public.app_admins where lower(email) = lower(trim(p_email)) and org_id = org
    and lower(role) in ('chairman','secretary','treasurer') and revoked_at is null and not coalesce(suspended, false);
  if a.email is null then raise exception 'Choose a leader from your group'; end if;
  if nm = '' or idno = '' or digits !~ '^(254|0)?[17][0-9]{8}$' then
    raise exception 'Enter the full name, ID number and a valid Kenyan mobile number'; end if;
  tail := right(digits, 9);
  perform pg_advisory_xact_lock(hashtext(org::text));
  if exists (select 1 from public.member_logins l join auth.users u on u.id = l.user_id where lower(u.email) = lower(a.email))
    then raise exception 'This leader''s membership is already unlocked'; end if;

  select * into m from public.members where org_id = org and id_number = idno limit 1;
  if m.id is null then
    select * into m from public.members where org_id = org
      and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = tail limit 1;
  end if;
  if m.id is null then
    select * into m from public.members where org_id = org and lower(trim(name)) = lower(nm) limit 1;
    if m.id is not null and (coalesce(m.id_number, '') <> '' or coalesce(m.phone, '') <> '') then
      raise exception 'A member with that name already exists with a different ID and phone. Correct the details first.'; end if;
  end if;

  if m.id is null then
    insert into public.members (org_id, name, phone, id_number, area)
    values (org, nm, '0' || tail, idno, trim(coalesce(p_area, ''))) returning * into m;
  else
    if coalesce(m.id_number, '') <> '' and m.id_number <> idno then
      raise exception 'That mobile number belongs to a member with a different ID'; end if;
    if coalesce(m.phone, '') <> '' and right(regexp_replace(m.phone, '\D', '', 'g'), 9) <> tail then
      raise exception 'The mobile number does not match that member''s record'; end if;
    update public.members set id_number = idno, phone = '0' || tail where id = m.id;
  end if;

  result := public.link_leader_membership(a.email, m.member_no);
  insert into public.audit_log (org_id, actor, action, area, item)
  values (org, coalesce(auth.jwt() ->> 'email', ''), 'Changed', 'members', 'Membership unlocked for ' || a.email || ': ' || m.name);
  return result;
end $$;
revoke all on function public.chair_leaders(), public.chair_unlock_leader(text, text, text, text, text) from public, anon;
grant execute on function public.chair_leaders(), public.chair_unlock_leader(text, text, text, text, text) to authenticated;
commit;
