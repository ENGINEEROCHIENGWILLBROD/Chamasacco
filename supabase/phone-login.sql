-- Lets a member whose login was created with an email also sign in with their mobile number.
-- Run once in the Supabase SQL Editor. Safe to run more than once.
create table if not exists public.phone_login_tries (phone text not null, at timestamptz not null default now());
alter table public.phone_login_tries enable row level security; -- no policies: only the function below uses it

-- Gives back the login email ONLY when the password is correct. 5 wrong tries lock the number for 15 minutes.
create or replace function public.phone_login_email(p_phone text, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare k text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 9); found_email text;
begin
  if length(k) < 9 then return null; end if;
  perform pg_advisory_xact_lock(hashtext(k));
  delete from public.phone_login_tries where at < now() - interval '15 minutes';
  if (select count(*) from public.phone_login_tries t where t.phone = k) >= 5 then return null; end if;
  select u.email into found_email
    from public.members m
    join public.member_logins l on l.member_id = m.id
    join auth.users u on u.id = l.user_id
   where right(regexp_replace(coalesce(m.phone,''), '\D', '', 'g'), 9) = k
     and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password)
   order by u.last_sign_in_at desc nulls last
   limit 1;
  if found_email is null then insert into public.phone_login_tries(phone) values (k);
  else delete from public.phone_login_tries t where t.phone = k; end if;
  return found_email;
end $$;
revoke all on function public.phone_login_email(text, text) from public;
grant execute on function public.phone_login_email(text, text) to anon, authenticated;
