-- Run once in the Supabase SQL Editor, after events.sql. Member numbers and status.
-- If you ever run secretary-access.sql again, run this file again too.
begin;
alter table public.members add column if not exists member_no int;
alter table public.members add column if not exists status text not null default 'active'
  check (status in ('active','dormant','left'));

-- Last number used per group, so a deleted member's number is never reused.
create table if not exists public.member_counters (org_id uuid primary key, last int not null);
alter table public.member_counters enable row level security;
revoke all on public.member_counters from anon, authenticated;

drop trigger if exists member_number on public.members;
alter table public.members disable trigger audit;
update public.members m set member_no = n.no from (
  select x.id, coalesce((select last from public.member_counters c where c.org_id = x.org_id), 0)
    + row_number() over (partition by x.org_id order by x.created_at, x.id) as no
  from public.members x where x.member_no is null and x.org_id is not null) n
where m.id = n.id;
alter table public.members enable trigger audit;
insert into public.member_counters (org_id, last)
  select org_id, max(member_no) from public.members where org_id is not null and member_no is not null group by org_id
  on conflict (org_id) do update set last = greatest(public.member_counters.last, excluded.last);

create or replace function public.set_member_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.member_no := old.member_no;
  elsif new.org_id is not null then
    insert into public.member_counters as c (org_id, last) values (new.org_id, 1)
    on conflict (org_id) do update set last = c.last + 1 returning last into new.member_no;
  end if;
  return new;
end $$;
create trigger member_number before insert or update on public.members
  for each row execute function public.set_member_number();
create unique index if not exists member_no_per_org on public.members (org_id, member_no);

create or replace function public.sec_members() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'member_no', member_no, 'status', status, 'name', name,
    'phone', phone, 'id_number', id_number, 'area', area, 'kin', kin, 'kinPhone', "kinPhone",
    'created_at', created_at) order by name), '[]')
  from public.members where org_id = public.secretary_org();
$$;

create or replace function public.sec_set_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.members set status = p_status where id = p_id and org_id = public.secretary_org();
  if not found then raise exception 'Member not found'; end if;
end $$;
revoke all on function public.sec_set_status(uuid, text) from public, anon;
grant execute on function public.sec_set_status(uuid, text) to authenticated;
commit;
