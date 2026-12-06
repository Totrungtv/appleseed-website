-- Apple Seed Tarot AI: private member reading history
create table if not exists public.tarot_readings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 1200),
  spread_type text not null check (spread_type in ('single','three','five','celtic')),
  cards jsonb not null default '[]'::jsonb,
  interpretation text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists tarot_readings_user_created_idx
  on public.tarot_readings (user_id, created_at desc);
alter table public.tarot_readings enable row level security;
drop policy if exists "Users can read their own tarot readings" on public.tarot_readings;
create policy "Users can read their own tarot readings"
  on public.tarot_readings for select to authenticated
  using ((select auth.uid()) = user_id);
grant select on public.tarot_readings to authenticated;
revoke all on public.tarot_readings from anon;
