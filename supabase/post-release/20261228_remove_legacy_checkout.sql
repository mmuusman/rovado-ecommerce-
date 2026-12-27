-- Run by hand, once, after the new site has been live long enough that nobody still has the old one open (suggested: 7 days).
-- It removes what only the previous frontend used. It is kept outside `migrations/` so that an automatic push cannot run it early.
-- To undo: run 20261228000100_security_lockdown.sql again (it recreates the three functions) and the policy below.
begin;
drop function if exists public.create_order_secure(uuid, jsonb, jsonb, text, text, jsonb);
drop function if exists public.update_order_status_admin(bigint, text, text);
drop function if exists public.get_order_details(bigint);
-- Support messages now arrive only through submit_support_request, which checks and rate-limits them.
drop policy if exists "Anyone can submit contact" on public.contacts;
revoke insert on public.contacts from anon, authenticated;
commit;
