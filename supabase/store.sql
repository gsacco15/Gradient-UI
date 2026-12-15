-- STUDIO 888 store: waitlist sign-ups and commission enquiries.
-- Anyone can add a row (the /api/store function does, with the public key); nobody can read
-- them through the API. Read them in the Supabase dashboard: Table Editor → store_requests.
create table if not exists public.store_requests (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  product text not null check (product in ('888light-still', '888light', 'aqua')),
  kind text not null check (kind in ('waitlist', 'commission')),
  email text not null check (char_length(email) between 5 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name text check (char_length(name) <= 80),
  message text check (char_length(message) <= 2000)
);

alter table public.store_requests enable row level security;

drop policy if exists "Anyone can join a waitlist or enquire" on public.store_requests;
create policy "Anyone can join a waitlist or enquire" on public.store_requests
  for insert to anon, authenticated with check (true);

-- Inserts only: no select, update or delete grants for the public roles.
revoke all on public.store_requests from anon, authenticated;
grant insert (product, kind, email, name, message) on public.store_requests to anon, authenticated;
