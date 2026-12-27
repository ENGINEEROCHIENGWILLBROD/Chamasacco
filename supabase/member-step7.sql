create or replace function public.member_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', m.name, 'chama', o.name, 'number', 'M-' || upper(left(m.id::text, 6)),
    'registered', (m.created_at at time zone 'Africa/Nairobi')::date, 'id_number', m.id_number, 'dob', m.dob,
    'phone', m.phone, 'kin', m.kin, 'kin_phone', m."kinPhone", 'email', auth.jwt() ->> 'email')
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
$$;
revoke all on function public.member_profile() from public, anon;
grant execute on function public.member_profile() to authenticated;
