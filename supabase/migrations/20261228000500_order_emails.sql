-- =============================================================================
-- Order emails. The database decides which messages are due; the server sends them.
-- Queued by triggers, so no way of changing an order can forget one. Demonstration orders never queue any.
-- "accepted" means the email provider took the message. It does not claim that it was delivered or read.
-- Rollback: supabase/rollback/20261228000500_order_emails.down.sql
-- =============================================================================
create or replace function private.queue_order_email(p_order_id bigint, p_kind text, p_key text default '', p_detail jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.order_emails (order_id, kind, event_key, detail)
  select o.id, p_kind, p_key, jsonb_strip_nulls(p_detail) from public.orders o where o.id = p_order_id and not o.is_demo and nullif(o.email, '') is not null
  on conflict (order_id, kind, event_key) do nothing;
exception when others then raise warning 'Email % for order % was not queued: %', p_kind, p_order_id, sqlerrm;  -- a message must never block an order
end $$;

create or replace function public.queue_status_email() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_kind text := case when new.from_status is null and new.to_status = 'pending' then 'order_received' else
  case new.to_status when 'paid' then 'order_paid' when 'failed' then 'payment_failed' when 'shipped' then 'order_shipped' when 'delivered' then 'order_delivered' when 'cancelled' then 'order_cancelled' end end;
begin
  if v_kind is not null then perform private.queue_order_email(new.order_id, v_kind); end if;
  return null;
end $$;
create trigger queue_status_email after insert on public.order_status_history for each row execute function public.queue_status_email();

create or replace function public.queue_refund_email() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'succeeded' and (tg_op = 'INSERT' or old.status <> 'succeeded') then
    perform private.queue_order_email(new.order_id, 'refund_made', new.id::text, jsonb_build_object('amount', new.amount));
  end if;
  return null;
end $$;
create trigger queue_refund_email after insert or update of status on public.refunds for each row execute function public.queue_refund_email();

create or replace function public.queue_return_email() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then perform private.queue_order_email(new.order_id, 'return_requested', new.id::text);
  elsif new.status <> old.status and new.status in ('approved','rejected','received') then
    perform private.queue_order_email(new.order_id, 'return_' || new.status, new.id::text, jsonb_build_object('note', new.resolution_note));
  end if;
  return null;
end $$;
create trigger queue_return_email after insert or update of status on public.return_requests for each row execute function public.queue_return_email();

-- Hands messages to one server at a time. A message whose server stopped halfway is handed out again after five minutes.
-- The key stays the same for automatic attempts and changes when staff send the message again, which resets created_at.
create or replace function public.claim_order_emails(p_limit int default 10) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  update private.order_emails set status = 'expired', updated_at = now() where status in ('queued','sending') and created_at < now() - interval '3 days';
  with due as (select id from private.order_emails where status in ('queued','sending') and next_attempt_at <= now() order by id limit least(greatest(p_limit, 1), 50) for update skip locked),
  taken as (update private.order_emails e set status = 'sending', attempts = e.attempts + 1, next_attempt_at = now() + interval '5 minutes', updated_at = now() from due where e.id = due.id returning e.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'key', t.id || '-' || floor(extract(epoch from t.created_at) * 1000), 'kind', t.kind, 'detail', t.detail, 'to', o.email, 'token', private.guest_token(o.public_ref), 'order', private.order_json(o.id, true),
    'store', jsonb_build_object('name', s.legal_entity_name, 'address', s.postal_address, 'support_email', s.support_email)) order by t.id), '[]')
  into v from taken t join public.orders o on o.id = t.order_id cross join public.store_settings s;
  return v;
end $$;

create or replace function public.finish_order_email(p_id bigint, p_outcome text, p_provider_ref text default null, p_error text default null) returns void language sql security definer set search_path = '' as $$
  update private.order_emails set updated_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref), last_error = case when p_outcome = 'accepted' then null else left(p_error, 200) end,
    status = case when p_outcome in ('accepted','failed') then p_outcome when attempts >= 6 then 'failed' else 'queued' end,
    next_attempt_at = now() + make_interval(mins => (2 ^ least(attempts, 8))::int)  -- 2, 4, 8, 16, 32 minutes
  where id = p_id and status = 'sending';
$$;

create or replace function public.admin_retry_order_email(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('orders.fulfil');
  update private.order_emails set status = 'queued', attempts = 0, next_attempt_at = now(), created_at = now(), updated_at = now() where id = p_id and status in ('failed','expired');
  if not found then perform private.fail('EMAIL_NOT_RETRYABLE', 'Only an email that failed or expired can be sent again.'); end if;
  perform private.audit('order_email.retried', 'order_emails', p_id::text);
end $$;

revoke all on function public.queue_status_email(), public.queue_refund_email(), public.queue_return_email() from public, anon, authenticated;
revoke all on function public.claim_order_emails(int), public.finish_order_email(bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_order_emails(int), public.finish_order_email(bigint, text, text, text) to service_role;
revoke all on function public.admin_retry_order_email(bigint) from public, anon;
grant execute on function public.admin_retry_order_email(bigint) to authenticated;
