-- My Inner Mind: let people know when someone replies to their post
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run more than once.
-- Replies from before today don't count as new, so nobody gets a pile of old alerts.
alter table public.users add column if not exists reply_emails boolean not null default true;
alter table public.users add column if not exists replies_seen_at timestamptz not null default now();
alter table public.users add column if not exists reply_emailed_at timestamptz;
create table if not exists public.reply_seen (
  post_id text primary key,
  user_email text not null,
  seen_at timestamptz not null default now()
);
create index if not exists reply_seen_user_idx on public.reply_seen (user_email);
alter table public.reply_seen enable row level security;
revoke all on public.reply_seen from anon, authenticated;
