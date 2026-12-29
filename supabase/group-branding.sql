-- Group letterhead and logo. Run once in the Supabase SQL Editor. Safe to run again.
begin;
create table if not exists public.org_brand (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  logo text not null default '' check (length(logo) < 900000),
  letterhead text not null default '' check (length(letterhead) < 900000),
  tagline text not null default ''
);
alter table public.org_brand enable row level security;
revoke all on public.org_brand from anon, authenticated;

create or replace function public.brand_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select a.org_id from public.app_admins a where lower(a.email) = lower(auth.jwt() ->> 'email') and a.revoked_at is null
    union all
    select m.org_id from public.member_logins l join public.members m on m.id = l.member_id where l.user_id = auth.uid()
  )
  select jsonb_build_object('name', o.name, 'founder', o.name ~* '^sunrise 360',
    'location', o.location, 'phone', o.phone, 'email', o.email,
    'logo', coalesce(b.logo, ''), 'letterhead', coalesce(b.letterhead, ''), 'tagline', coalesce(b.tagline, ''))
  from public.organizations o left join public.org_brand b on b.org_id = o.id
  where o.id = (select org_id from mine where org_id is not null limit 1);
$$;

create or replace function public.brand_save(p_logo text, p_letterhead text, p_tagline text) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  select a.org_id into org from public.app_admins a where lower(a.email) = lower(auth.jwt() ->> 'email')
    and lower(a.role) = 'chairman' and a.revoked_at is null and not coalesce(a.suspended, false);
  if org is null then raise exception 'Chairman only'; end if;
  insert into public.org_brand values (org, p_logo, p_letterhead, left(trim(p_tagline), 120))
  on conflict (org_id) do update set logo = excluded.logo, letterhead = excluded.letterhead, tagline = excluded.tagline;
end $$;
revoke all on function public.brand_get(), public.brand_save(text, text, text) from public, anon;
grant execute on function public.brand_get(), public.brand_save(text, text, text) to authenticated;
commit;
