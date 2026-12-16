create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  objective text not null check (char_length(objective) between 1 and 6000),
  run_at timestamptz not null default now(),
  status text not null default 'queued'
    check (status in ('queued','running','awaiting_approval','completed','failed','cancelled')),
  result text,
  plan jsonb not null default '{}'::jsonb,
  requires_approval boolean not null default false,
  approved_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agent_jobs_due_idx on public.agent_jobs(status, run_at) where status='queued';
create index if not exists agent_jobs_user_created_idx on public.agent_jobs(user_id, created_at desc);
alter table public.agent_jobs enable row level security;
drop policy if exists "Users manage their own agent jobs" on public.agent_jobs;
create policy "Users manage their own agent jobs" on public.agent_jobs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.agent_jobs to authenticated;
