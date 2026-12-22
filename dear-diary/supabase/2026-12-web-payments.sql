-- My Inner Mind: web payments with Stripe
-- Safe to run more than once.
alter table public.users add column if not exists stripe_customer_id text;
alter table public.users add column if not exists stripe_subscription_id text;
create index if not exists users_stripe_customer_idx on public.users (stripe_customer_id);
select 'ok' as done;
