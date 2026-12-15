-- My Inner Mind: replies in communities + one free community
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run more than once.

-- 1. Replies (reached only through /api/db, same as every other table)
do $$
declare t text;
begin
  select format_type(atttypid, atttypmod) into t from pg_attribute
   where attrelid = 'public.community_posts'::regclass and attname = 'id';
  execute format('create table if not exists public.community_replies (
    id            uuid primary key default gen_random_uuid(),
    post_id       %s not null references public.community_posts(id) on delete cascade,
    community_id  text not null,
    user_id       text not null,
    display_name  text,
    content       text not null check (char_length(content) <= 1000),
    is_anonymous  boolean not null default true,
    from_hallie   boolean not null default false,
    created_at    timestamptz not null default now())', t);
end $$;
create index if not exists community_replies_post_idx on public.community_replies (post_id, created_at);
alter table public.community_replies enable row level security;
revoke all on public.community_replies from anon, authenticated;

-- 2. One free community. Posts from the other free boards move into it. Nothing is deleted.
do $$
declare home public.communities.id%type;
begin
  select id into home from public.communities where slug = 'daily-checkin';
  if home is null then raise exception 'Could not find the Daily Check-in community. Nothing was changed.'; end if;
  update public.community_posts set community_id = home
   where community_id in (select id from public.communities where min_tier = 'free' and id <> home);
  update public.communities set min_tier = 'archived' where min_tier = 'free' and id <> home;
  update public.communities set name = 'The Community', emoji = '🌿', min_tier = 'free',
    description = 'Check in, share a win, say what you''re grateful for. Post anonymously if you want.' where id = home;
end $$;
