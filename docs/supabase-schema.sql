-- PassKit Zero-Knowledge Supabase Schema
-- Run this in your Supabase Dashboard -> SQL Editor.
-- The database stores ONLY encrypted VaultEnvelope ciphertext.
-- Plaintext passwords and decrypted vault data NEVER leave the user's device.

create table if not exists public.vaults (
  user_id uuid primary key references auth.users(id) on delete cascade,
  vault_id text not null,
  envelope jsonb not null,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vaults enable row level security;

-- Drop existing policies safely if re-running this script
drop policy if exists "Users can read own vault" on public.vaults;
drop policy if exists "Users can insert own vault" on public.vaults;
drop policy if exists "Users can update own vault" on public.vaults;
drop policy if exists "Users can delete own vault" on public.vaults;

create policy "Users can read own vault"
  on public.vaults for select
  using (auth.uid() = user_id);

create policy "Users can insert own vault"
  on public.vaults for insert
  with check (auth.uid() = user_id);

create policy "Users can update own vault"
  on public.vaults for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own vault"
  on public.vaults for delete
  using (auth.uid() = user_id);
