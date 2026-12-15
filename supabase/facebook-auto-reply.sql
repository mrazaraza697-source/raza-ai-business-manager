create table if not exists public.facebook_auto_reply_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  page_id text not null,
  page_name text not null,
  enabled boolean not null default false,
  business_context text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (char_length(business_context) <= 3000)
);

create table if not exists public.facebook_auto_reply_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null,
  event_type text not null check (event_type in ('message','comment')),
  customer_text_redacted text,
  reply_text text,
  status text not null default 'processing' check (status in ('processing','replied','failed')),
  needs_human boolean not null default false,
  error text,
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists facebook_auto_reply_events_recent_idx
  on public.facebook_auto_reply_events (user_id, created_at desc);
alter table public.facebook_auto_reply_settings enable row level security;
alter table public.facebook_auto_reply_events enable row level security;
