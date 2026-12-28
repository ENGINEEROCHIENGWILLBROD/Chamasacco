-- Chairman only: members of their own group who have a login
create or replace function public.chairman_users()
returns table(name text, phone text, signed_in boolean)
language sql stable security definer set search_path = '' as $$
  select m.name::text, m.phone::text,
         coalesce(u.raw_user_meta_data->>'temp','false') <> 'true'
  from public.app_admins a
  join public.members m on m.org_id = a.org_id
  join public.member_logins l on l.member_id = m.id
  join auth.users u on u.id = l.user_id
  where lower(a.email) = lower(auth.jwt()->>'email')
    and a.role = 'chairman' and a.revoked_at is null
    and not coalesce(a.suspended,false)
  order by u.created_at desc
$$;
revoke all on function public.chairman_users() from public, anon;
grant execute on function public.chairman_users() to authenticated;
