-- Secure server-side storage for owner-approved automatic Facebook Page posting.
create table if not exists public.social_autopost_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  page_id text not null,
  page_name text not null,
  enabled boolean not null default false,
  business_context text not null default '',
  timezone text not null default 'Asia/Karachi',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (char_length(business_context) <= 3000)
);

create table if not exists public.social_autopost_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null,
  slot_key text not null,
  scheduled_at timestamptz not null,
  published_at timestamptz,
  message text,
  status text not null default 'generating' check (status in ('generating','published','failed')),
  meta_post_id text,
  error text,
  created_at timestamptz not null default now(),
  unique (user_id, page_id, slot_key)
);

create index if not exists social_autopost_posts_user_recent_idx
  on public.social_autopost_posts (user_id, scheduled_at desc);

alter table public.social_autopost_settings enable row level security;
alter table public.social_autopost_posts enable row level security;
-- No client policies; only server-side service-role code accesses these tables.
