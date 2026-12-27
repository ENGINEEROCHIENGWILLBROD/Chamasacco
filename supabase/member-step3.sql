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
