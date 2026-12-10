-- RAZA AI BUSINESS MANAGER: user-controlled long-term AI memory
-- Run once in the Supabase SQL Editor for project wdxqnoyjclplrgtudqfp.

create table if not exists public.ai_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory text not null check (char_length(trim(memory)) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_memories_user_created_idx
  on public.ai_memories (user_id, created_at desc);

alter table public.ai_memories enable row level security;

grant select, insert, update, delete on public.ai_memories to authenticated;

drop policy if exists "Users can read their own AI memories" on public.ai_memories;
create policy "Users can read their own AI memories"
  on public.ai_memories for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their own AI memories" on public.ai_memories;
create policy "Users can add their own AI memories"
  on public.ai_memories for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own AI memories" on public.ai_memories;
create policy "Users can update their own AI memories"
  on public.ai_memories for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own AI memories" on public.ai_memories;
create policy "Users can delete their own AI memories"
  on public.ai_memories for delete
  to authenticated
  using ((select auth.uid()) = user_id);
