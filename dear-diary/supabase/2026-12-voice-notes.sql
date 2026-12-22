-- My Inner Mind: monthly voice notes for Off the Record members
-- Safe to run more than once.

-- Private storage for the audio (members only get short-lived play links)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice-notes', 'voice-notes', false, 52428800, array['audio/*', 'video/mp4'])
on conflict (id) do nothing;

create table if not exists public.otr_voice_notes (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  note       text,
  path       text not null,
  created_at timestamptz not null default now()
);
alter table public.otr_voice_notes enable row level security;
revoke all on public.otr_voice_notes from anon, authenticated;

select 'ok' as done;
