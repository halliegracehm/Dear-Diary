-- My Inner Mind: combine the paid rooms + podcast guest requests
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run more than once.
-- Nothing is deleted. Old rooms are set to 'archived', which only Hallie can see.

-- 1. Podcast guest requests (reached only through the app's server)
create table if not exists public.podcast_guest_requests (
  id           uuid primary key default gen_random_uuid(),
  user_email   text not null,
  username     text,
  on_air_name  text not null,
  topic        text not null,
  availability text,
  status       text not null default 'new',
  created_at   timestamptz not null default now()
);
alter table public.podcast_guest_requests enable row level security;
revoke all on public.podcast_guest_requests from anon, authenticated;

-- 2. The new paid rooms
insert into public.communities (slug, name, description, emoji, min_tier)
select v.slug, v.name, v.description, v.emoji, v.min_tier
from (values
  ('healing',        'Healing & Growth', 'For overthinking, healing, and becoming who you''re meant to be.', '🌱', 'community'),
  ('goals-career',   'Goals & Career',   'Goals, routines, work, and the business you''re building.',      '💼', 'community'),
  ('parenthood',     'Parenthood',       'For moms, dads, and caregivers. The hard parts and the sweet ones.', '🧸', 'community'),
  ('off-the-record', 'Off the Record',   'Hallie is in here. Suggest episode topics and ask her anything.',  '🎙️', 'premium')
) as v(slug, name, description, emoji, min_tier)
where not exists (select 1 from public.communities c where c.slug = v.slug);

update public.communities set name = 'Healing & Growth', emoji = '🌱', min_tier = 'community',
  description = 'For overthinking, healing, and becoming who you''re meant to be.' where slug = 'healing';

-- 3. Move posts from the old $6.99 rooms into the new ones (same audience, so nothing becomes more public)
update public.community_posts set community_id = (select id from public.communities where slug = 'healing')
 where community_id in (select id from public.communities where slug in ('anxiety') and min_tier = 'community');
update public.community_posts set community_id = (select id from public.communities where slug = 'goals-career')
 where community_id in (select id from public.communities where slug in ('manifesting', 'morning') and min_tier = 'community');
update public.community_replies r set community_id = p.community_id::text
  from public.community_posts p where r.post_id = p.id and r.community_id <> p.community_id::text;

-- 4. Retire the old rooms. Posts from the old $12.99 rooms stay where they are, hidden.
update public.communities set min_tier = 'archived'
 where slug not in ('daily-checkin', 'healing', 'goals-career', 'parenthood', 'off-the-record')
   and min_tier <> 'archived';

-- 5. Check: this should list exactly 5 rooms
select name, min_tier from public.communities where min_tier <> 'archived' order by min_tier, name;
