-- My Inner Mind: let Confession Booth posters say it's OK to read their post on the podcast
-- Safe to run more than once.
alter table public.community_posts add column if not exists ok_to_read boolean not null default false;
select 'ok' as done;
