-- My Inner Mind: plan refresh
-- Safe to run more than once.

-- Counts Hallie's Insight uses (Community gets 5 a month)
create table if not exists public.ai_insight_uses (
  id         uuid primary key default gen_random_uuid(),
  user_email text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_insight_uses_user_idx on public.ai_insight_uses (user_email, created_at);
alter table public.ai_insight_uses enable row level security;
revoke all on public.ai_insight_uses from anon, authenticated;

-- Open the three topic rooms to everyone while the app grows
update public.communities set min_tier = 'free' where slug in ('healing', 'goals-career', 'parenthood');

select name, min_tier from public.communities where min_tier <> 'archived' order by min_tier, name;
