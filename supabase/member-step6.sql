create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.my_org() references public.organizations(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  venue text not null default '',
  meet_at timestamp not null,
  agenda text not null default '',
  minutes text not null default '',
  published boolean not null default false
);
create table if not exists public.meeting_rsvps (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  attending boolean not null,
  primary key (meeting_id, member_id)
);
alter table public.meetings enable row level security;
alter table public.meeting_rsvps enable row level security;
drop policy if exists "own organization" on public.meetings;
create policy "own organization" on public.meetings for all to authenticated
  using (org_id = public.my_org() and public.is_admin())
  with check (org_id = public.my_org() and public.is_admin());
drop policy if exists "own organization" on public.meeting_rsvps;
create policy "own organization" on public.meeting_rsvps for select to authenticated
  using (public.is_admin() and exists (select 1 from public.meetings x where x.id = meeting_id and x.org_id = public.my_org()));
revoke all on public.meetings, public.meeting_rsvps from anon, authenticated;
grant select, insert, update, delete on public.meetings to authenticated;
grant select on public.meeting_rsvps to authenticated;

create or replace function public.member_meetings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'venue', x.venue, 'meet_at', x.meet_at,
      'agenda', x.agenda, 'minutes', case when x.published then x.minutes else '' end,
      'attending', r.attending, 'upcoming', x.meet_at >= (now() at time zone 'Africa/Nairobi')) order by x.meet_at desc), '[]')
    from public.meetings x left join public.meeting_rsvps r on r.meeting_id = x.id and r.member_id = m.id
    where x.org_id = m.org_id)
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
$$;
create or replace function public.member_rsvp(p_meeting uuid, p_attending boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.meeting_rsvps (meeting_id, member_id, attending)
  select x.id, m.id, p_attending from public.member_logins l
    join public.members m on m.id = l.member_id
    join public.organizations o on o.id = m.org_id and o.status = 'active'
    join public.meetings x on x.org_id = m.org_id
   where l.user_id = auth.uid() and x.id = p_meeting and x.meet_at >= (now() at time zone 'Africa/Nairobi')
  on conflict (meeting_id, member_id) do update set attending = excluded.attending;
  if not found then raise exception 'This meeting is not open for confirmation'; end if;
end $$;
revoke all on function public.member_meetings(), public.member_rsvp(uuid, boolean) from public, anon;
grant execute on function public.member_meetings(), public.member_rsvp(uuid, boolean) to authenticated;
