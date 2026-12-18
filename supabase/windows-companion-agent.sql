-- RAZA TECH AI: secure Windows companion pairing foundation.
-- Device credentials and pairing codes are server-only. No browser role receives access.

create table if not exists public.agent_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null check (char_length(trim(device_name)) between 1 and 100),
  platform text not null default 'windows' check (platform in ('windows')),
  agent_version text not null default '0.1.0' check (char_length(agent_version) <= 40),
  token_hash text not null unique check (char_length(token_hash) = 64),
  status text not null default 'active' check (status in ('active','revoked')),
  capabilities text[] not null default array['filesystem.read_metadata']::text[],
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists agent_devices_user_status_idx
  on public.agent_devices (user_id, status, created_at desc);

create table if not exists public.agent_pairing_codes (
  code_hash text primary key check (char_length(code_hash) = 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists agent_pairing_codes_user_created_idx
  on public.agent_pairing_codes (user_id, created_at desc);
create index if not exists agent_pairing_codes_expires_idx
  on public.agent_pairing_codes (expires_at);

alter table public.agent_devices enable row level security;
alter table public.agent_pairing_codes enable row level security;

-- These tables are accessed only by authenticated server handlers using the server secret.
revoke all on public.agent_devices from anon, authenticated;
revoke all on public.agent_pairing_codes from anon, authenticated;
grant all on public.agent_devices to service_role;
grant all on public.agent_pairing_codes to service_role;
