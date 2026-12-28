-- =============================================================================
-- Checkout, orders and payments. All money and stock decisions happen here.
-- Errors carry a stable machine code in HINT and a customer-safe message.
-- Rollback: supabase/rollback/20261228000300_commerce_functions.down.sql
-- =============================================================================
create or replace function private.fail(p_code text, p_message text, p_details jsonb default '{}') returns void
language plpgsql set search_path = '' as $$
begin raise exception using message = p_message, hint = p_code, detail = p_details::text, errcode = 'P0001'; end $$;

create or replace function private.require_permission(p text) returns void language plpgsql stable set search_path = '' as $$
begin if not public.has_permission(p) then raise exception 'You do not have permission to do this.' using errcode = '42501', hint = 'FORBIDDEN'; end if; end $$;

create or replace function private.require_second_step() returns void language plpgsql stable set search_path = '' as $$
begin if not public.second_step_done() then raise exception 'Enter the code from your authenticator app to continue.' using errcode = '42501', hint = 'SECOND_STEP_REQUIRED'; end if; end $$;

-- High-risk actions need a password (or MFA) check in the last 15 minutes, not just a live session.
create or replace function private.require_recent_auth() returns void language plpgsql stable set search_path = '' as $$
begin
  if coalesce((select max((a->>'timestamp')::bigint) from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]' end) a
      where jsonb_typeof(a) = 'object'), 0) < extract(epoch from now()) - 900 then
    raise exception 'Please confirm your password to continue.' using errcode = '42501', hint = 'REAUTH_REQUIRED';
  end if;
end $$;

create or replace function private.audit(p_action text, p_type text, p_id text, p_details jsonb default '{}') returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
  values (auth.uid(), (select role from public.profiles where id = auth.uid()), p_action, p_type, p_id, p_details);
$$;

create or replace function private.rate_limit(p_bucket text, p_max int, p_seconds int) returns void
language plpgsql set search_path = '' as $$
declare v_client text; v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_seconds) * p_seconds); v_hits int; v_headers jsonb;
begin
  if not public.is_end_user_request() then return; end if;
  v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_client := coalesce(auth.uid()::text, v_headers->>'cf-connecting-ip', btrim(split_part(v_headers->>'x-forwarded-for', ',', 1)), 'unknown');
  insert into private.rate_limits as r values (p_bucket, md5(v_client), v_window) on conflict (bucket, client, window_start) do update set hits = r.hits + 1 returning hits into v_hits;
  if v_hits > p_max then perform private.fail('RATE_LIMITED', 'Too many attempts. Please wait a few minutes and try again.'); end if;
  if random() < 0.01 then delete from private.rate_limits where window_start < now() - interval '1 day'; end if;
end $$;

create or replace function private.guest_token(p_ref text) returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_ref, (select value from private.secrets where name = 'guest_token'), 'sha256'), 'hex');
$$;

-- --------------------------------------------------------------------- pricing
-- The only place prices, discounts, shipping and tax are worked out. The cart
-- preview and the order itself both call it, so they cannot disagree.
create or replace function private.price_cart(p_items jsonb, p_country text, p_region text, p_method_id bigint, p_coupon text, p_email text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  s public.store_settings; v_lines jsonb; v_sub numeric := 0; v_discount numeric := 0; v_ship numeric; v_tax numeric := 0; v_ok boolean; v_unavailable int;
  promo public.promotions; v_coupon jsonb; v_eligible numeric; v_used int; v_options jsonb := '[]'; v_method jsonb; v_msg text; v_taxes jsonb := '[]';
begin
  select * into s from public.store_settings;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then perform private.fail('CART_EMPTY', 'Your cart is empty.'); end if;
  if jsonb_array_length(p_items) > 50 then perform private.fail('CART_TOO_LARGE', 'An order can contain up to 50 different items.'); end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i) <> 'object' or coalesce(i->>'product_id','') !~ '^[0-9]{1,15}$' or coalesce(i->>'qty','') !~ '^[1-9][0-9]{0,2}$') then
    perform private.fail('CART_INVALID', 'Something in your cart is not valid. Please remove it and try again.');
  end if;

  with req as (select (i->>'product_id')::bigint id, sum((i->>'qty')::int)::int qty, min(ord) ord from jsonb_array_elements(p_items) with ordinality t(i, ord) group by 1),
  priced as (
    select r.*, p.title, p.slug, p.sku, p.image, p.price, coalesce(p.stock_quantity, 0) stock,
      case when p.id is null or not p.is_active or p.stock = 'contact' then 'unavailable' when coalesce(p.stock_quantity, 0) = 0 then 'out_of_stock'
        when r.qty > s.max_qty_per_line then 'over_limit' when r.qty > p.stock_quantity then 'insufficient_stock' else 'ok' end state
    from req r left join public.products p on p.id = r.id)
  select jsonb_agg(jsonb_build_object('product_id', id, 'title', title, 'slug', slug, 'sku', sku, 'image', image, 'unit_price', price, 'qty', qty,
      'line_total', case when state in ('unavailable','out_of_stock') then 0 else price * qty end, 'max_qty', least(stock, s.max_qty_per_line), 'state', state) order by ord),
    coalesce(sum(price * qty) filter (where state not in ('unavailable','out_of_stock')), 0), bool_and(state = 'ok')
  into v_lines, v_sub, v_ok from priced;

  if nullif(btrim(p_coupon), '') is not null then
    select * into promo from public.promotions where code = upper(btrim(p_coupon));
    select coalesce(sum((l->>'line_total')::numeric), 0) into v_eligible from jsonb_array_elements(v_lines) l
      where promo.product_ids is null or (l->>'product_id')::bigint = any (promo.product_ids);
    v_msg := case when promo.id is null or not promo.is_active or promo.starts_at > now() then 'This code is not valid.'
      when promo.ends_at is not null and promo.ends_at <= now() then 'This offer has ended.'
      when v_sub < promo.min_subtotal then 'Spend at least ' || promo.min_subtotal || ' ' || s.currency || ' to use this code.'
      when v_eligible = 0 then 'This code does not apply to anything in your cart.' end;
    if v_msg is null and promo.usage_limit is not null then
      select count(*) into v_used from public.coupon_redemptions r where r.promotion_id = promo.id;
      if v_used >= promo.usage_limit then v_msg := 'This code has been fully used.'; end if;
    end if;
    if v_msg is null and promo.per_customer_limit is not null and (auth.uid() is not null or p_email is not null) then
      select count(*) into v_used from public.coupon_redemptions r where r.promotion_id = promo.id and (r.user_id = auth.uid() or r.email = lower(btrim(p_email)));
      if v_used >= promo.per_customer_limit then v_msg := 'You have already used this code.'; end if;
    end if;
    if v_msg is null then v_discount := case promo.kind when 'percent' then round(v_eligible * promo.value / 100, 2) else least(promo.value, v_eligible) end; end if;
    v_coupon := jsonb_build_object('code', upper(btrim(p_coupon)), 'valid', v_msg is null, 'message', coalesce(v_msg, promo.name), 'promotion_id', case when v_msg is null then promo.id end);
  end if;

  if p_country is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'price', case when m.free_over is not null and v_sub - v_discount >= m.free_over then 0 else m.price end,
        'min_days', m.min_days, 'max_days', m.max_days, 'verified', m.is_verified) order by case when m.free_over is not null and v_sub - v_discount >= m.free_over then 0 else m.price end, m.id), '[]')
      into v_options from public.shipping_methods m join public.shipping_zones z on z.id = m.zone_id
      where z.is_active and m.is_active and p_country = any (z.countries) and (s.payment_mode = 'demo' or m.is_verified);
    select o into v_method from jsonb_array_elements(v_options) with ordinality t(o, n) order by ((o->>'id')::bigint is not distinct from p_method_id) desc, n limit 1;
    v_ship := (v_method->>'price')::numeric;
    select coalesce(sum(amount), 0), coalesce(jsonb_agg(jsonb_build_object('name', name, 'rate_bps', rate_bps, 'amount', amount)), '[]') into v_tax, v_taxes from (
      select t.name, t.rate_bps, round((v_sub - v_discount + case when t.applies_to_shipping then coalesce(v_ship, 0) else 0 end) * t.rate_bps / 10000, 2) amount
      from public.tax_rules t where t.is_active and t.country = p_country and (t.region is null or lower(t.region) = lower(btrim(coalesce(p_region, '')))) and (s.payment_mode = 'demo' or t.is_verified)) x;
  end if;
  return jsonb_build_object('currency', s.currency, 'payment_mode', s.payment_mode, 'lines', v_lines, 'all_available', v_ok, 'subtotal', v_sub, 'discount', v_discount, 'coupon', v_coupon,
    'shipping_options', v_options, 'shipping_method', v_method, 'shipping', v_ship, 'taxes', v_taxes, 'tax', v_tax, 'total', v_sub - v_discount + coalesce(v_ship, 0) + v_tax,
    'ships_to_country', p_country is null or v_method is not null);
end $$;

create or replace function public.quote_cart(p_items jsonb, p_country text default null, p_region text default null, p_shipping_method bigint default null, p_coupon text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if nullif(btrim(p_coupon), '') is not null then perform private.rate_limit('coupon', 40, 600); end if;  -- slows code guessing
  return private.price_cart(p_items, p_country, p_region, p_shipping_method, p_coupon, null);
end $$;

-- ------------------------------------------------------------------- lifecycle
create or replace function private.restore_stock(p_order_id bigint) returns void language plpgsql set search_path = '' as $$
begin
  update public.orders set stock_restored_at = now() where id = p_order_id and stock_restored_at is null;
  if not found then return; end if;  -- already returned: retries must not add stock twice
  perform set_config('app.stock_reason', 'order_released', true), set_config('app.stock_order', p_order_id::text, true);
  perform 1 from public.products p where p.id in (select product_id from public.order_items where order_id = p_order_id) order by p.id for update;
  update public.products p set stock_quantity = p.stock_quantity + i.qty
  from (select product_id, sum(qty)::int qty from public.order_items where order_id = p_order_id group by 1) i where i.product_id = p.id;
  perform set_config('app.stock_reason', '', true), set_config('app.stock_order', '', true);
  delete from public.coupon_redemptions where order_id = p_order_id;  -- frees the code for reuse
end $$;

create or replace function private.transition_order(p_order_id bigint, p_to text, p_actor text, p_note text default null) returns void
language plpgsql set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then perform private.fail('ORDER_NOT_FOUND', 'Order not found.'); end if;
  if o.status = p_to then return; end if;
  if not exists (select 1 from private.order_transitions where from_status = o.status and to_status = p_to) then
    perform private.fail('INVALID_TRANSITION', format('An order that is %s cannot be changed to %s.', replace(o.status, '_', ' '), replace(p_to, '_', ' ')));
  end if;
  update public.orders set status = p_to, delivery_status = case when p_to in ('shipped','out_for_delivery','delivered') then p_to else delivery_status end,
    reserved_until = case when p_to = 'payment_pending' then reserved_until end, updated_at = now() where id = p_order_id;
  insert into public.order_status_history (order_id, from_status, to_status, note, actor_type, actor_id) values (p_order_id, o.status, p_to, p_note, p_actor, auth.uid());
  if p_to in ('cancelled','failed') then perform private.restore_stock(p_order_id); end if;
end $$;

create or replace function public.release_expired_reservations() returns int language plpgsql security definer set search_path = '' as $$
declare v record; n int := 0;
begin
  for v in select id from public.orders where status = 'payment_pending' and reserved_until < now() order by id for update skip locked limit 200 loop
    perform private.transition_order(v.id, 'cancelled', 'system', 'Payment was not completed in time, so the reserved items were released.');
    update public.orders set payment_status = 'failed' where id = v.id; n := n + 1;
  end loop;
  return n;
end $$;

create or replace function private.order_json(p_id bigint, p_full boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'ref', o.public_ref, 'status', o.status, 'payment_status', o.payment_status, 'payment_method', o.payment_method, 'is_demo', o.is_demo, 'currency', o.currency,
    'created_at', o.created_at, 'updated_at', o.updated_at, 'reserved_until', o.reserved_until, 'carrier', o.carrier, 'tracking_number', o.tracking_number,
    'subtotal', o.subtotal, 'discount', o.discount, 'coupon_code', o.coupon_code, 'shipping', o.shipping, 'shipping_method', o.shipping_method, 'tax', o.tax, 'total', o.total,
    'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'title', i.title, 'slug', coalesce(i.slug, p.slug), 'sku', i.sku, 'image', i.image, 'price', i.price, 'qty', i.qty) order by i.id)
      from public.order_items i left join public.products p on p.id = i.product_id where i.order_id = o.id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('status', h.to_status, 'note', h.note, 'at', h.created_at) order by h.id) from public.order_status_history h where h.order_id = o.id), '[]'),
    'refunded', coalesce((select sum(r.amount) from public.refunds r where r.order_id = o.id and r.status = 'succeeded'), 0),
    'can_cancel', o.status in ('pending','payment_pending','processing') and o.payment_status not in ('paid','partially_refunded','refund_pending'),
    'can_return', o.status = 'delivered' and not exists (select 1 from public.return_requests r where r.order_id = o.id and r.status in ('requested','approved','received')))
  || case when p_full then jsonb_build_object('email', o.email, 'notes', o.notes, 'shipping_address', coalesce(o.shipping_address, jsonb_strip_nulls(jsonb_build_object(
        'full_name', btrim(concat_ws(' ', o.billing->>'first_name', o.billing->>'last_name')), 'line1', coalesce(o.billing->>'street', o.billing->>'address'), 'line2', o.billing->>'apartment',
        'city', o.billing->>'city', 'region', o.billing->>'state', 'postal_code', coalesce(o.billing->>'zip', o.billing->>'postcode'), 'country', o.billing->>'country', 'phone', o.billing->>'phone'))),
      'returns', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'reason', r.reason, 'resolution_note', r.resolution_note, 'created_at', r.created_at) order by r.id) from public.return_requests r where r.order_id = o.id), '[]'),
      'refunds', coalesce((select jsonb_agg(jsonb_build_object('amount', r.amount, 'status', r.status, 'created_at', r.created_at) order by r.created_at) from public.refunds r where r.order_id = o.id), '[]')) else '{}' end
  from public.orders o where o.id = p_id;
$$;

-- -------------------------------------------------------------------- checkout
create or replace function public.place_order(p_items jsonb, p_contact jsonb, p_address jsonb, p_payment_method text, p_idempotency_key uuid,
  p_expected_total numeric, p_shipping_method bigint default null, p_coupon text default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.store_settings; o public.orders; q jsonb; v_hash text; v_email text := lower(btrim(p_contact->>'email')); v_country text := upper(btrim(p_address->>'country'));
  rule public.country_rules; v_postal text := btrim(coalesce(p_address->>'postal_code', '')); v_errors jsonb := '{}'; v_status text; v_pay text; v_addr jsonb;
begin
  if p_idempotency_key is null then perform private.fail('CHECKOUT_INVALID', 'Please refresh the page and try again.'); end if;
  -- Serialise retries of the same checkout, then return the first result instead of ordering twice.
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  v_hash := md5(jsonb_build_array(p_items, p_contact, p_address, p_payment_method, p_shipping_method, p_coupon)::text);
  select * into o from public.orders where idempotency_key = p_idempotency_key;
  if o.id is not null then
    if o.user_id is distinct from auth.uid() or o.request_hash <> v_hash then perform private.fail('IDEMPOTENCY_CONFLICT', 'This checkout was already submitted with different details. Please review your cart and try again.'); end if;
    return jsonb_build_object('order', private.order_json(o.id, true), 'access_token', private.guest_token(o.public_ref), 'replayed', true);
  end if;

  perform private.rate_limit('place_order', 12, 600);
  select * into s from public.store_settings;
  if auth.uid() is null and not s.guest_checkout_enabled then perform private.fail('SIGN_IN_REQUIRED', 'Please sign in to complete your order.'); end if;

  if coalesce(v_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then v_errors := v_errors || '{"email":"Enter a valid email address."}'; end if;
  if length(regexp_replace(coalesce(p_contact->>'phone', ''), '[^0-9]', '', 'g')) not between 7 and 15 then v_errors := v_errors || '{"phone":"Enter a phone number with 7 to 15 digits."}'; end if;
  if length(btrim(coalesce(p_address->>'full_name', ''))) not between 2 and 120 then v_errors := v_errors || '{"full_name":"Enter the recipient''s full name."}'; end if;
  if length(btrim(coalesce(p_address->>'line1', ''))) not between 3 and 200 then v_errors := v_errors || '{"line1":"Enter a street address."}'; end if;
  if length(btrim(coalesce(p_address->>'city', ''))) not between 2 and 100 then v_errors := v_errors || '{"city":"Enter a town or city."}'; end if;
  select * into rule from public.country_rules where code = v_country;
  if rule.postal_required is not false and v_postal = '' then v_errors := v_errors || '{"postal_code":"Enter a postal code."}';
  elsif v_postal <> '' and (length(v_postal) > 12 or v_postal !~ coalesce(rule.postal_pattern, '.')) then v_errors := v_errors || jsonb_build_object('postal_code', 'Enter a valid postal code' || coalesce(', for example ' || rule.postal_example, '') || '.'); end if;
  if coalesce(rule.region_required, false) and btrim(coalesce(p_address->>'region', '')) = '' then v_errors := v_errors || jsonb_build_object('region', 'Enter a ' || lower(rule.region_label) || '.'); end if;
  if v_errors <> '{}' then perform private.fail('CHECKOUT_INVALID', 'Please check the highlighted details.', v_errors); end if;
  if length(coalesce(p_address->>'line2', '')) > 200 or length(coalesce(p_address->>'region', '')) > 100 then perform private.fail('CHECKOUT_INVALID', 'Part of the address is too long.'); end if;

  if not ((p_payment_method = 'demo' and s.payment_mode = 'demo') or (p_payment_method = 'cod' and s.cod_enabled) or (p_payment_method = 'card' and s.card_enabled and s.payment_mode = 'live')) then
    perform private.fail('PAYMENT_METHOD_UNAVAILABLE', 'That payment method is not available. Please choose another.');
  end if;

  -- Locks: coupon first, then products in id order. Everyone queues the same way, so no deadlocks and no overselling.
  if nullif(btrim(p_coupon), '') is not null then perform 1 from public.promotions where code = upper(btrim(p_coupon)) for update; end if;
  if jsonb_typeof(p_items) = 'array' then
    perform 1 from public.products where id in (select (i->>'product_id')::bigint from jsonb_array_elements(p_items) i where i->>'product_id' ~ '^[0-9]{1,15}$') order by id for update;
  end if;
  q := private.price_cart(p_items, v_country, p_address->>'region', p_shipping_method, p_coupon, v_email);
  if not (q->>'all_available')::boolean then perform private.fail('STOCK_CHANGED', 'Some items are no longer available in the quantity you chose.', q); end if;
  if (q->'shipping_method') is null or q->'shipping_method' = 'null' then perform private.fail('SHIPPING_UNAVAILABLE', 'We do not deliver to that country yet.'); end if;
  if p_shipping_method is not null and (q->'shipping_method'->>'id')::bigint <> p_shipping_method then perform private.fail('SHIPPING_CHANGED', 'That delivery option is no longer available. Please choose another.', q); end if;
  if nullif(btrim(p_coupon), '') is not null and not (q->'coupon'->>'valid')::boolean then perform private.fail('COUPON_INVALID', q->'coupon'->>'message', q); end if;
  if p_expected_total is distinct from (q->>'total')::numeric then perform private.fail('PRICE_CHANGED', 'The total has changed since you reviewed it. Please check the updated amount.', q); end if;

  v_status := case when s.payment_mode = 'live' and p_payment_method = 'card' then 'payment_pending' else 'pending' end;
  v_pay := case when p_payment_method = 'demo' then 'not_charged' when p_payment_method = 'cod' then 'due_on_delivery' else 'pending' end;
  v_addr := jsonb_strip_nulls(jsonb_build_object('full_name', btrim(p_address->>'full_name'), 'line1', btrim(p_address->>'line1'), 'line2', nullif(btrim(p_address->>'line2'), ''), 'city', btrim(p_address->>'city'),
    'region', nullif(btrim(p_address->>'region'), ''), 'postal_code', nullif(upper(v_postal), ''), 'country', v_country, 'phone', btrim(p_contact->>'phone')));
  insert into public.orders (user_id, email, currency, subtotal, discount, shipping, tax, total, status, payment_status, payment_method, delivery_status, coupon_code, shipping_method, shipping_address, billing,
    notes, is_demo, idempotency_key, request_hash, reserved_until)
  values (auth.uid(), v_email, s.currency, (q->>'subtotal')::numeric, (q->>'discount')::numeric, (q->>'shipping')::numeric, (q->>'tax')::numeric, (q->>'total')::numeric, v_status, v_pay, p_payment_method, 'processing',
    case when (q->>'discount')::numeric > 0 then q->'coupon'->>'code' end, q->'shipping_method'->>'name', v_addr, jsonb_build_object('email', v_email, 'phone', p_contact->>'phone'),
    nullif(left(btrim(p_notes), 1000), ''), s.payment_mode = 'demo', p_idempotency_key, v_hash, case when v_status = 'payment_pending' then now() + make_interval(mins => s.reservation_minutes) end)
  returning * into o;
  insert into public.order_items (order_id, product_id, title, slug, sku, image, price, qty)
  select o.id, (l->>'product_id')::bigint, l->>'title', l->>'slug', l->>'sku', l->>'image', (l->>'unit_price')::numeric, (l->>'qty')::int from jsonb_array_elements(q->'lines') l;
  perform set_config('app.stock_reason', 'order_placed', true), set_config('app.stock_order', o.id::text, true);
  update public.products p set stock_quantity = p.stock_quantity - (l->>'qty')::int from jsonb_array_elements(q->'lines') l where p.id = (l->>'product_id')::bigint;
  perform set_config('app.stock_reason', '', true), set_config('app.stock_order', '', true);
  if (q->>'discount')::numeric > 0 then
    insert into public.coupon_redemptions (order_id, promotion_id, user_id, email, amount) values (o.id, (q->'coupon'->>'promotion_id')::bigint, auth.uid(), v_email, (q->>'discount')::numeric);
  end if;
  insert into public.order_status_history (order_id, to_status, actor_type, actor_id, note) values (o.id, v_status, 'customer', auth.uid(),
    case when o.is_demo then 'Demo order placed. No payment was taken and nothing will be shipped.' when v_status = 'payment_pending' then 'Order placed. Waiting for payment confirmation.' else 'Order placed.' end);
  return jsonb_build_object('order', private.order_json(o.id, true), 'access_token', private.guest_token(o.public_ref), 'replayed', false);
end $$;

create or replace function private.authorise_order(p_ref text, p_token text) returns bigint language plpgsql stable set search_path = '' as $$
declare v_id bigint;
begin
  select id into v_id from public.orders where public_ref = upper(btrim(p_ref)) and ((user_id is not null and user_id = auth.uid() and public.second_step_done()) or p_token = private.guest_token(public_ref));
  if v_id is null then perform private.fail('ORDER_NOT_FOUND', 'We could not find that order. Check the reference, or sign in to the account that placed it.'); end if;
  return v_id;
end $$;

create or replace function public.get_order(p_ref text, p_token text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin return private.order_json(private.authorise_order(p_ref, p_token), true); end $$;

-- Guests who lost their link: status only, no name, address or phone.
create or replace function public.track_order(p_ref text, p_email text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.rate_limit('track_order', 20, 600);
  select id into v_id from public.orders where public_ref = upper(btrim(p_ref)) and email = lower(btrim(p_email));
  return case when v_id is not null then private.order_json(v_id, false) end;  -- null, not an error, so failed guesses still count towards the limit
end $$;

create or replace function public.cancel_order(p_ref text, p_token text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint := private.authorise_order(p_ref, p_token); o public.orders;
begin
  select * into o from public.orders where id = v_id for update;
  if o.status not in ('pending','payment_pending','processing') or o.payment_status in ('paid','partially_refunded','refund_pending') then
    perform private.fail('CANNOT_CANCEL', 'This order can no longer be cancelled online. Please contact support.');
  end if;
  perform private.transition_order(v_id, 'cancelled', 'customer', 'Cancelled by the customer.');
  return private.order_json(v_id, true);
end $$;

create or replace function public.request_return(p_ref text, p_reason text, p_details text default null, p_token text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint := private.authorise_order(p_ref, p_token); o public.orders; v_window int; v_delivered timestamptz;
begin
  select * into o from public.orders where id = v_id for update;
  if o.status <> 'delivered' then perform private.fail('RETURN_NOT_ELIGIBLE', 'Returns can be requested once an order has been delivered.'); end if;
  select return_window_days into v_window from public.store_settings;
  select max(created_at) into v_delivered from public.order_status_history where order_id = v_id and to_status = 'delivered';
  if v_window is not null and v_delivered < now() - make_interval(days => v_window) then perform private.fail('RETURN_WINDOW_CLOSED', format('The %s-day return window for this order has closed.', v_window)); end if;
  if exists (select 1 from public.return_requests where order_id = v_id and status in ('requested','approved','received')) then perform private.fail('RETURN_EXISTS', 'A return is already open for this order.'); end if;
  insert into public.return_requests (order_id, user_id, reason, details) values (v_id, o.user_id, p_reason, nullif(left(btrim(p_details), 2000), ''));
  return private.order_json(v_id, true);
end $$;

-- -------------------------------------------------- payment provider events
-- Called only by the payment server after it has verified the provider's signature.
create or replace function public.record_payment_event(p_provider text, p_event_id text, p_kind text, p_order_ref text, p_payment_ref text, p_amount numeric, p_currency text,
  p_occurred_at timestamptz default now(), p_refund_ref text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_event bigint; v_outcome text := 'applied'; v_refund public.refunds; v_paid numeric; v_refunded numeric;
begin
  insert into public.payment_events (provider, event_id, kind, payment_ref, amount, currency, occurred_at) values (p_provider, p_event_id, p_kind, p_payment_ref, p_amount, upper(p_currency), p_occurred_at)
  on conflict (provider, event_id) do nothing returning id into v_event;
  if v_event is null then return jsonb_build_object('outcome', 'duplicate'); end if;
  select * into o from public.orders where public_ref = p_order_ref for update;
  if o.id is null then select x.* into o from public.orders x join public.payments p on p.order_id = x.id where p.provider = p_provider and p.provider_ref = p_payment_ref for update of x; end if;
  if o.id is null then
    insert into public.order_alerts (kind, detail) values ('unmatched_payment', format('%s event %s (%s) matches no order.', p_provider, p_event_id, p_kind));
    update public.payment_events set outcome = 'unmatched' where id = v_event; return jsonb_build_object('outcome', 'unmatched');
  end if;

  if p_kind = 'payment_succeeded' then
    insert into public.payments (order_id, provider, provider_ref, amount, currency, status) values (o.id, p_provider, p_payment_ref, p_amount, upper(p_currency), 'succeeded')
    on conflict (provider, provider_ref) do update set status = case when public.payments.status = 'disputed' then 'disputed' else 'succeeded' end, amount = excluded.amount, updated_at = now();
    if o.is_demo then v_outcome := 'demo_order';
      insert into public.order_alerts (order_id, kind, detail) values (o.id, 'payment_on_demo_order', 'A real payment arrived for a demo order. Refund it.');
    elsif p_amount <> o.total or upper(p_currency) <> o.currency then v_outcome := 'amount_mismatch';
      insert into public.order_alerts (order_id, kind, detail) values (o.id, 'amount_mismatch', format('Received %s %s but the order total is %s %s. The order was not marked paid.', p_amount, upper(p_currency), o.total, o.currency));
    elsif (select count(*) from public.payments where order_id = o.id and status in ('succeeded','disputed')) > 1 then v_outcome := 'duplicate_payment';
      insert into public.order_alerts (order_id, kind, detail) values (o.id, 'duplicate_payment', 'More than one payment succeeded for this order. Refund the extra payment.');
    elsif o.status = 'payment_pending' then
      update public.orders set payment_status = 'paid', paid_at = now() where id = o.id;
      perform private.transition_order(o.id, 'paid', 'payment_provider', 'Payment confirmed.');
    elsif o.status in ('cancelled','failed') then v_outcome := 'late_payment';
      update public.orders set payment_status = 'paid', paid_at = now() where id = o.id;
      insert into public.order_alerts (order_id, kind, detail) values (o.id, 'late_payment', 'Payment arrived after the order was cancelled and its stock released. Refund it or contact the customer.');
    else v_outcome := 'ignored'; end if;
  elsif p_kind = 'payment_failed' then
    if o.status = 'payment_pending' then  -- the customer can still retry until the reservation ends
      insert into public.payments (order_id, provider, provider_ref, amount, currency, status) values (o.id, p_provider, p_payment_ref, coalesce(p_amount, o.total), upper(coalesce(p_currency, o.currency)), 'failed')
      on conflict (provider, provider_ref) do update set status = case when public.payments.status = 'pending' then 'failed' else public.payments.status end, updated_at = now();
    else v_outcome := 'ignored'; end if;      -- e.g. a failure delivered after the success
  elsif p_kind = 'payment_expired' then
    if o.status = 'payment_pending' then
      update public.orders set payment_status = 'failed' where id = o.id;
      perform private.transition_order(o.id, 'failed', 'payment_provider', 'Payment was not completed. No charge was made.');
    else v_outcome := 'ignored'; end if;
  elsif p_kind in ('refund_succeeded','refund_failed') then
    select * into v_refund from public.refunds where provider = p_provider and (provider_ref = p_refund_ref or (order_id = o.id and status = 'requested' and provider_ref is null and amount = p_amount)) order by provider_ref nulls last limit 1 for update;
    if v_refund.id is null and p_kind = 'refund_succeeded' then  -- refunded directly in the provider's dashboard
      insert into public.refunds (order_id, amount, reason, status, provider, provider_ref, idempotency_key) values (o.id, p_amount, 'Issued in the payment provider dashboard', 'succeeded', p_provider, p_refund_ref, gen_random_uuid());
    elsif v_refund.status = 'succeeded' and p_kind = 'refund_succeeded' then v_outcome := 'ignored';
    else update public.refunds set status = case when p_kind = 'refund_succeeded' then 'succeeded' else 'failed' end, provider_ref = coalesce(p_refund_ref, provider_ref), updated_at = now() where id = v_refund.id; end if;
    perform private.settle_refunds(o.id);
  elsif p_kind in ('dispute_opened','dispute_won','dispute_lost') then
    update public.payments set status = case p_kind when 'dispute_won' then 'succeeded' else 'disputed' end, updated_at = now() where provider = p_provider and provider_ref = p_payment_ref;
    update public.orders set payment_status = case p_kind when 'dispute_won' then 'paid' when 'dispute_lost' then 'charged_back' else 'disputed' end, updated_at = now() where id = o.id;
    insert into public.order_alerts (order_id, kind, detail) values (o.id, p_kind, 'The customer''s bank ' || case p_kind when 'dispute_opened' then 'opened a dispute. Respond in the provider dashboard before its deadline.' when 'dispute_won' then 'closed the dispute in the store''s favour.' else 'closed the dispute in the customer''s favour.' end);
  else v_outcome := 'unsupported'; end if;
  update public.payment_events set order_id = o.id, outcome = v_outcome where id = v_event;
  return jsonb_build_object('outcome', v_outcome, 'order_status', (select status from public.orders where id = o.id));
end $$;

-- Derives refund state from the refunds table, so repeated or reordered events converge on the same answer.
create or replace function private.settle_refunds(p_order_id bigint) returns void language plpgsql set search_path = '' as $$
declare o public.orders; v_done numeric; v_open boolean; v_to text; v_shipped boolean;
begin
  select * into o from public.orders where id = p_order_id for update;
  select coalesce(sum(amount) filter (where status = 'succeeded'), 0), coalesce(bool_or(status = 'requested'), false) into v_done, v_open from public.refunds where order_id = p_order_id;
  v_to := case when v_done >= o.total then 'refunded' when v_open then 'refund_pending' when v_done > 0 then 'partially_refunded' end;
  if v_to is null then  -- every refund failed: go back to where the order was
    update public.orders set payment_status = 'paid' where id = p_order_id and payment_status = 'refund_pending';
    if o.status = 'refund_pending' then
      select from_status into v_to from public.order_status_history where order_id = p_order_id and to_status = 'refund_pending' order by id desc limit 1;
      update public.orders set status = coalesce(v_to, 'processing') where id = p_order_id;
      insert into public.order_status_history (order_id, from_status, to_status, note, actor_type) values (p_order_id, 'refund_pending', coalesce(v_to, 'processing'), 'The refund did not go through. We are looking into it.', 'system');
    end if;
    return;
  end if;
  update public.orders set payment_status = v_to, updated_at = now() where id = p_order_id;
  if o.status = 'cancelled' and v_to <> 'refunded' then return; end if;
  select exists (select 1 from public.order_status_history where order_id = p_order_id and to_status in ('shipped','out_for_delivery','delivered')) into v_shipped;
  if o.status <> v_to then perform private.transition_order(p_order_id, v_to, 'system'); end if;
  if v_to = 'refunded' and not v_shipped then perform private.restore_stock(p_order_id); end if;
end $$;

-- Attach the provider's session to an order before redirecting the customer to pay.
create or replace function public.get_payable_order(p_ref text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where public_ref = p_ref and private.guest_token(public_ref) = p_token;
  if o.id is null then perform private.fail('ORDER_NOT_FOUND', 'Order not found.'); end if;
  if o.is_demo or o.payment_method <> 'card' or o.status <> 'payment_pending' or o.reserved_until < now() then perform private.fail('NOT_PAYABLE', 'This order is not waiting for payment.'); end if;
  return jsonb_build_object('id', o.id, 'ref', o.public_ref, 'email', o.email, 'total', o.total, 'currency', o.currency, 'reserved_until', o.reserved_until);
end $$;

do $$ declare f text; begin
  foreach f in array array['quote_cart(jsonb,text,text,bigint,text)','place_order(jsonb,jsonb,jsonb,text,uuid,numeric,bigint,text,text)','get_order(text,text)','track_order(text,text)','cancel_order(text,text)','request_return(text,text,text,text)'] loop
    execute format('revoke all on function public.%s from public; grant execute on function public.%s to anon, authenticated, service_role', f, f);
  end loop;
  foreach f in array array['record_payment_event(text,text,text,text,text,numeric,text,timestamptz,text)','release_expired_reservations()','get_payable_order(text,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated; grant execute on function public.%s to service_role', f, f);
  end loop;
end $$;
