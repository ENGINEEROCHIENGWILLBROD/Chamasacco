-- Run once in Supabase Dashboard > SQL Editor
create table public.app_admins (email text primary key);
alter table public.app_admins enable row level security;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins
                 where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null default '',
  kin text not null default '',
  "kinPhone" text not null default '',
  months numeric[] not null default array[0,0,0,0,0,0,0,0,0,0,0,0]::numeric[],
  "depositDed" numeric not null default 0,
  "interestDed" numeric not null default 0,
  loan numeric not null default 0,
  settled text not null default '',
  created_at timestamptz not null default now()
);

create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  member text not null,
  amount numeric not null check (amount >= 0),
  date date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  member text not null,
  amount numeric not null check (amount >= 0),
  date date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  member text not null,
  amount numeric not null check (amount >= 0),
  date date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.members enable row level security;
create policy "admins only" on public.members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.members to authenticated;

alter table public.contributions enable row level security;
create policy "admins only" on public.contributions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.contributions to authenticated;

alter table public.loans enable row level security;
create policy "admins only" on public.loans for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.loans to authenticated;

alter table public.transactions enable row level security;
create policy "admins only" on public.transactions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.transactions to authenticated;

-- CHANGE THIS to the email you will sign in with
insert into public.app_admins (email) values ('you@example.com');
