-- RAZA TECH AI: persisted task execution tracking.
alter table public.tasks
  add column if not exists execution_status text not null default 'not_started',
  add column if not exists action_type text,
  add column if not exists execution_result text,
  add column if not exists execution_error text,
  add column if not exists execution_attempts integer not null default 0,
  add column if not exists execution_started_at timestamptz,
  add column if not exists execution_completed_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tasks_execution_status_check'
      and conrelid = 'public.tasks'::regclass
  ) then
    alter table public.tasks
      add constraint tasks_execution_status_check
      check (execution_status in ('not_started','queued','running','completed','failed','awaiting_approval'))
      not valid;
  end if;
end $$;

create index if not exists tasks_agent_execution_queue_idx
  on public.tasks (execution_status, created_at)
  where agent_job_id is not null;
