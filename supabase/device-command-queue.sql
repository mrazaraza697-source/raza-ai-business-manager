-- Secure, device-scoped read-only command queue. Only the server service role may access this table.
create table if not exists public.agent_device_commands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  device_id uuid not null references public.agent_devices(id) on delete cascade,
  command_type text not null check (command_type in ('list_folder_metadata')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and payload = '{}'::jsonb),
  status text not null default 'pending_approval'
    check (status in ('pending_approval','approved','running','completed','failed','rejected','expired')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  claimed_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '10 minutes')
);

create index if not exists agent_device_commands_owner_created_idx
  on public.agent_device_commands (user_id, created_at desc);
create index if not exists agent_device_commands_device_status_expiry_idx
  on public.agent_device_commands (device_id, status, expires_at);

alter table public.agent_device_commands enable row level security;
revoke all on public.agent_device_commands from anon, authenticated;
grant all on public.agent_device_commands to service_role;
