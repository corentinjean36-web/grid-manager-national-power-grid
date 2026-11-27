-- Run this once in your Supabase project's SQL Editor.
-- The browser app only uses the project's public key. Never put a service-role
-- or secret key in the app.

create table if not exists public.grid_saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  save_data jsonb not null check (jsonb_typeof(save_data) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.grid_saves enable row level security;
revoke all on table public.grid_saves from anon, authenticated;
grant select, insert, update on table public.grid_saves to authenticated;

create policy "Read own grid save"
  on public.grid_saves for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Create own grid save"
  on public.grid_saves for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Update own grid save"
  on public.grid_saves for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
