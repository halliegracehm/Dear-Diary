-- My Inner Mind: make room for scrambled private writing (it is longer than the original text)
-- Run once in Supabase → SQL Editor → New query → paste → Run, BEFORE adding PRIVATE_WRITING_KEY in Vercel.
-- Doesn't change or remove anything already saved. Safe to run more than once.
alter table public.entries       alter column title type text, alter column content type text;
alter table public.letters       alter column title type text, alter column content type text;
alter table public.grove_entries alter column note  type text;
alter table public.trackers      alter column name  type text;
alter table public.tracker_logs  alter column note  type text;
alter table public.therapy_items alter column text  type text;
