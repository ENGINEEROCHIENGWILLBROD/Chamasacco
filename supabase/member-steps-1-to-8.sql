-- Member portal, steps 1-8. Run this whole file once.
begin;
-- Step 1: Member Dashboard. Safe to run more than once.
create table if not exists public.member_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  member_id uuid not null unique references public.members(id) on delete cascade
);
-- No policies: only the function below (and you) can read this table.
alter table public.member_logins enable row level security;

alter table public.organizations add column if not exists contrib_amount numeric;
alter table public.organizations add column if not exists contrib_day int check (contrib_day between 1 and 28);

-- Takes no arguments, so a member can only ever get their own record.
create or replace function public.member_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; o public.organizations; paid numeric; extra numeric; acts jsonb; due date;
  today date := (now() at time zone 'Africa/Nairobi')::date;
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
   where l.user_id = auth.uid();
  if m.id is null then return null; end if;
  select * into o from public.organizations where id = m.org_id;
  if o.id is null or o.status <> 'active' then return null; end if;
  select coalesce(sum(x), 0) into paid from unnest(m.months) x;
  select coalesce(sum(amount), 0) into extra from public.contributions
   where member_id = m.id and org_id = m.org_id;
  select coalesce(jsonb_agg(t order by t.date desc), '[]') into acts from (
    select * from (
      select 'Contribution' as type, amount, date, note from public.contributions where member_id = m.id and org_id = m.org_id
      union all select 'Loan', amount, date, note from public.loans where member_id = m.id and org_id = m.org_id
      union all select 'Transaction', amount, date, note from public.transactions where member_id = m.id and org_id = m.org_id
    ) a order by date desc limit 8) t;
  if o.contrib_day is not null then
    due := date_trunc('month', today)::date + (o.contrib_day - 1);
    if due < today then due := (due + interval '1 month')::date; end if;
  end if;
  return jsonb_build_object('name', m.name, 'chama', o.name,
    'savings', greatest(0, paid - m."depositDed" - m."interestDed") + extra,
    'contributions', paid + extra, 'loan', m.loan,
    'due_date', due, 'due_amount', o.contrib_amount, 'activity', acts);
end $$;
revoke all on function public.member_dashboard() from public, anon;
grant execute on function public.member_dashboard() to authenticated;
-- Step 2: My Savings. Run after step 1. Safe to run more than once.
alter table public.transactions add column if not exists kind text not null default 'other'
  check (kind in ('deposit','withdrawal','other'));

create or replace function public.member_savings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; o public.organizations; hist jsonb; moves jsonb; months numeric[];
  paid numeric; extra numeric; dep numeric; wd numeric;
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
   where l.user_id = auth.uid();
  if m.id is null then return null; end if;
  select * into o from public.organizations where id = m.org_id;
  if o.id is null or o.status <> 'active' then return null; end if;
  select coalesce(sum(x), 0) into paid from unnest(m.months) x;
  select coalesce(sum(amount), 0), coalesce(jsonb_agg(jsonb_build_object('date', date, 'amount', amount, 'note', note) order by date desc), '[]')
    into extra, hist from public.contributions where member_id = m.id and org_id = m.org_id;
  select coalesce(sum(amount) filter (where kind = 'deposit'), 0), coalesce(sum(amount) filter (where kind = 'withdrawal'), 0),
    coalesce(jsonb_agg(jsonb_build_object('date', date, 'amount', amount, 'note', note, 'kind', kind) order by date desc), '[]')
    into dep, wd, moves from public.transactions where member_id = m.id and org_id = m.org_id and kind <> 'other';
  select array_agg(coalesce(m.months[i], 0) + coalesce((select sum(amount) from public.contributions c
      where c.member_id = m.id and c.org_id = m.org_id
        and date_trunc('month', c.date) = make_date(extract(year from now())::int, i, 1)), 0) order by i)
    into months from generate_series(1, 12) i;
  return jsonb_build_object('name', m.name, 'chama', o.name, 'year', extract(year from now())::int,
    'expected', o.contrib_amount, 'months', months, 'history', hist, 'moves', moves,
    'deductions', m."depositDed" + m."interestDed",
    'total', greatest(0, paid - m."depositDed" - m."interestDed") + extra + dep - wd);
end $$;
revoke all on function public.member_savings() from public, anon;
grant execute on function public.member_savings() to authenticated;
-- Step 3: My Loans. Run after steps 1 and 2.
alter table public.transactions drop constraint if exists transactions_kind_check;
alter table public.transactions add constraint transactions_kind_check
  check (kind in ('deposit','withdrawal','repayment','other'));

create table if not exists public.loan_applications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  amount numeric not null check (amount > 0),
  months int not null check (months between 1 and 36),
  purpose text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  approved_amount numeric check (approved_amount > 0),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists one_pending_loan on public.loan_applications (member_id) where status = 'pending';
alter table public.loan_applications enable row level security;
drop policy if exists "own organization" on public.loan_applications;
create policy "own organization" on public.loan_applications for all to authenticated
  using (org_id = public.my_org() and public.is_admin())
  with check (org_id = public.my_org() and public.is_admin());
revoke all on public.loan_applications from anon, authenticated;
grant select on public.loan_applications to authenticated;
grant update (status, approved_amount, decided_at) on public.loan_applications to authenticated;

create or replace function public.member_loans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', m.name, 'chama', o.name, 'balance', m.loan,
    'applications', (select coalesce(jsonb_agg(to_jsonb(a) - 'org_id' - 'member_id' order by a.created_at desc), '[]')
       from public.loan_applications a where a.member_id = m.id and a.org_id = m.org_id),
    'repayments', (select coalesce(jsonb_agg(jsonb_build_object('date', t.date, 'amount', t.amount, 'note', t.note) order by t.date desc), '[]')
       from public.transactions t where t.member_id = m.id and t.org_id = m.org_id and t.kind = 'repayment'))
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active'
  where l.user_id = auth.uid();
$$;

create or replace function public.member_apply_loan(p_amount numeric, p_months int, p_purpose text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members;
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
    join public.organizations o on o.id = mm.org_id and o.status = 'active' where l.user_id = auth.uid();
  if m.id is null then raise exception 'No member account'; end if;
  if exists (select 1 from public.loan_applications where member_id = m.id and status = 'pending') then
    raise exception 'You already have a pending application'; end if;
  insert into public.loan_applications (org_id, member_id, amount, months, purpose)
  values (m.org_id, m.id, p_amount, p_months, left(coalesce(p_purpose, ''), 300));
end $$;
revoke all on function public.member_loans(), public.member_apply_loan(numeric, int, text) from public, anon;
grant execute on function public.member_loans(), public.member_apply_loan(numeric, int, text) to authenticated;
alter table public.organizations add column if not exists pay_instructions text not null default '';
create table if not exists public.member_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  purpose text not null check (purpose in ('contribution','repayment','issue')),
  amount numeric not null default 0 check (amount >= 0),
  code text, paid_on date not null default current_date,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  issue text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists member_payment_code on public.member_payments (org_id, code) where status <> 'rejected';
alter table public.member_payments enable row level security;
drop policy if exists "own organization" on public.member_payments;
create policy "own organization" on public.member_payments for select to authenticated
  using (org_id = public.my_org() and public.is_admin());
revoke all on public.member_payments from anon, authenticated;
grant select on public.member_payments to authenticated;

create or replace function public.member_payment_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('instructions', o.pay_instructions, 'reference', 'M-' || upper(left(m.id::text, 6)),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p) - 'org_id' - 'member_id' order by p.created_at desc), '[]')
      from public.member_payments p where p.member_id = m.id and p.org_id = m.org_id))
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
$$;

create or replace function public.member_submit_payment(p_purpose text, p_amount numeric, p_code text, p_date date, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members; c text := nullif(upper(trim(p_code)), '');
begin
  select mm.* into m from public.member_logins l join public.members mm on mm.id = l.member_id
    join public.organizations o on o.id = mm.org_id and o.status = 'active' where l.user_id = auth.uid();
  if m.id is null then raise exception 'No member account'; end if;
  if p_purpose <> 'issue' and (c is null or coalesce(p_amount, 0) <= 0 or p_date is null or p_date > current_date + 1) then
    raise exception 'Enter a valid amount, code and date'; end if;
  insert into public.member_payments (org_id, member_id, purpose, amount, code, paid_on, issue)
  values (m.org_id, m.id, p_purpose, coalesce(p_amount, 0), c, coalesce(p_date, current_date), left(coalesce(p_note, ''), 300));
exception when unique_violation then raise exception 'That payment code was already submitted';
end $$;

create or replace function public.decide_payment(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.member_payments; who text;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.member_payments set status = p_status
   where id = p_id and org_id = public.my_org() and status = 'pending' returning * into p;
  if p.id is null then raise exception 'Payment not found or already decided'; end if;
  if p_status <> 'confirmed' or p.purpose = 'issue' then return; end if;
  select name into who from public.members where id = p.member_id;
  if p.purpose = 'contribution' then
    insert into public.contributions (org_id, member_id, member, amount, date, note)
    values (p.org_id, p.member_id, who, p.amount, p.paid_on, 'M-Pesa ' || p.code);
  else
    insert into public.transactions (org_id, member_id, member, amount, date, note, kind)
    values (p.org_id, p.member_id, who, p.amount, p.paid_on, 'M-Pesa ' || p.code, 'repayment');
  end if;
end $$;

create or replace function public.set_pay_instructions(p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.organizations set pay_instructions = left(p_text, 1000) where id = public.my_org();
end $$;
revoke all on function public.member_payment_info(), public.member_submit_payment(text, numeric, text, date, text),
  public.decide_payment(uuid, text), public.set_pay_instructions(text) from public, anon;
grant execute on function public.member_payment_info(), public.member_submit_payment(text, numeric, text, date, text),
  public.decide_payment(uuid, text), public.set_pay_instructions(text) to authenticated;
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.my_org() references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('announcement','meeting','agm','deadline','update','emergency')),
  title text not null check (length(title) between 1 and 120),
  body text not null default '' check (length(body) <= 2000),
  event_date date,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists "own organization" on public.announcements;
create policy "own organization" on public.announcements for all to authenticated
  using (org_id = public.my_org() and public.is_admin())
  with check (org_id = public.my_org() and public.is_admin());
revoke all on public.announcements from anon, authenticated;
grant select, insert, delete on public.announcements to authenticated;

create or replace function public.member_announcements() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_agg(to_jsonb(a) - 'org_id' order by (a.kind = 'emergency') desc, a.created_at desc), '[]')
            from public.announcements a where a.org_id = m.org_id)
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
$$;
revoke all on function public.member_announcements() from public, anon;
grant execute on function public.member_announcements() to authenticated;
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
create table if not exists public.member_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  kind text not null check (kind in ('complaint','question','discrepancy','chairman','treasurer')),
  message text not null check (length(message) between 1 and 1000),
  reply text not null default '' check (length(reply) <= 1000),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now()
);
alter table public.member_requests enable row level security;
drop policy if exists "own organization" on public.member_requests;
create policy "own organization" on public.member_requests for all to authenticated
  using (org_id = public.my_org() and public.is_admin())
  with check (org_id = public.my_org() and public.is_admin());
revoke all on public.member_requests from anon, authenticated;
grant select on public.member_requests to authenticated;
grant update (reply, status) on public.member_requests to authenticated;

create or replace function public.member_support() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('title', coalesce(nullif(a.client_role, ''), 'Chairman'),
        'name', a.full_name, 'phone', a.phone, 'email', a.email)), '[]') from public.app_admins a
      where a.org_id = m.org_id and a.role = 'chairman' and not coalesce(a.suspended, false) and a.revoked_at is null
        and lower(coalesce(nullif(a.client_role, ''), 'chairman')) in ('chairman', 'treasurer')),
    'requests', (select coalesce(jsonb_agg(to_jsonb(r) - 'org_id' - 'member_id' order by r.created_at desc), '[]')
      from public.member_requests r where r.member_id = m.id and r.org_id = m.org_id))
  from public.member_logins l join public.members m on m.id = l.member_id
  join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
$$;
create or replace function public.member_request(p_kind text, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.member_requests (org_id, member_id, kind, message)
  select m.org_id, m.id, p_kind, trim(p_message) from public.member_logins l
    join public.members m on m.id = l.member_id
    join public.organizations o on o.id = m.org_id and o.status = 'active' where l.user_id = auth.uid();
  if not found then raise exception 'No member account'; end if;
end $$;
revoke all on function public.member_support(), public.member_request(text, text) from public, anon;
grant execute on function public.member_support(), public.member_request(text, text) to authenticated;
commit;
