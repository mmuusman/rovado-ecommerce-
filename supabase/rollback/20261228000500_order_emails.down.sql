-- Stops queuing and sending. The queue itself is kept as a record of what was sent.
drop trigger if exists queue_status_email on public.order_status_history;
drop trigger if exists queue_refund_email on public.refunds;
drop trigger if exists queue_return_email on public.return_requests;
drop function if exists public.queue_status_email();
drop function if exists public.queue_refund_email();
drop function if exists public.queue_return_email();
drop function if exists public.claim_order_emails(int);
drop function if exists public.finish_order_email(bigint, text, text, text);
drop function if exists public.admin_retry_order_email(bigint);
drop function if exists private.queue_order_email(bigint, text, text, jsonb);
