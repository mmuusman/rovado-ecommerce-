-- =============================================================================
-- Catalog search, customer self-service and staff operations.
-- Rollback: supabase/rollback/20261228000400_catalog_and_admin_functions.down.sql
-- =============================================================================
create or replace function public.get_storefront() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('payment_mode', s.payment_mode, 'currency', s.currency, 'guest_checkout', s.guest_checkout_enabled, 'max_qty_per_line', s.max_qty_per_line, 'return_window_days', s.return_window_days,
    'policies_confirmed', s.policies_confirmed, 'order_emails', s.payment_mode = 'live' and s.order_emails_confirmed, 'legal_entity_name', s.legal_entity_name, 'postal_address', s.postal_address, 'support_email', s.support_email, 'support_phone', s.support_phone, 'support_hours', s.support_hours,
    'payment_methods', (case when s.payment_mode = 'demo' then '["demo"]'::jsonb else '[]' end) || (case when s.payment_mode = 'live' and s.card_enabled then '["card"]'::jsonb else '[]' end) || (case when s.cod_enabled then '["cod"]'::jsonb else '[]' end),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'postal_pattern', r.postal_pattern, 'postal_example', r.postal_example, 'postal_required', coalesce(r.postal_required, true), 'region_required', coalesce(r.region_required, false), 'region_label', coalesce(r.region_label, 'State / province / region')) order by c.code)
      from (select distinct unnest(z.countries) code from public.shipping_zones z where z.is_active and exists (select 1 from public.shipping_methods m where m.zone_id = z.id and m.is_active and (s.payment_mode = 'demo' or m.is_verified))) c left join public.country_rules r on r.code = c.code), '[]'),
    'shipping', coalesce((select jsonb_agg(jsonb_build_object('zone', z.name, 'countries', z.countries, 'name', m.name, 'price', m.price, 'free_over', m.free_over, 'min_days', m.min_days, 'max_days', m.max_days) order by z.id, m.price) from public.shipping_methods m join public.shipping_zones z on z.id = m.zone_id where z.is_active and m.is_active and (s.payment_mode = 'demo' or m.is_verified)), '[]'),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'slug', c.slug, 'description', c.description, 'count', n.n) order by c.sort_order, c.name) from public.categories c join lateral (select count(*) n from public.products p where p.category_id = c.id and p.is_active) n on n.n > 0 where c.is_active), '[]'))
  from public.store_settings s;
$$;

create or replace function private.product_card(p public.products) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'slug', p.slug, 'title', p.title, 'brand', p.brand, 'image', p.image, 'price', p.price, 'summary', p.short_description,
    'compare_at', case when p.compare_at_verified and p.old_price > p.price then p.old_price end, 'is_new', coalesce(p.is_new, false),
    'stock', case when p.stock = 'contact' then 'unavailable' when coalesce(p.stock_quantity, 0) = 0 then 'out' when p.stock_quantity <= 5 then 'low' else 'in' end,
    'category', (select jsonb_build_object('name', c.name, 'slug', c.slug) from public.categories c where c.id = p.category_id),
    'rating', (select jsonb_build_object('average', round(avg(r.rating), 1), 'count', count(*)) from public.reviews r where r.product_id = p.id and r.status = 'approved' having count(*) > 0));
$$;

-- Tolerates typos through trigram similarity. Facets count everything that matches the text and category,
-- so choosing one brand does not hide the others.
create or replace function public.search_catalog(p_query text default null, p_category text default null, p_brands text[] default null, p_min numeric default null, p_max numeric default null,
  p_in_stock boolean default false, p_min_rating numeric default null, p_collection text default null, p_sort text default 'relevance', p_limit int default 24, p_offset int default 0, p_ids bigint[] default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_q text := left(btrim(regexp_replace(lower(coalesce(p_query, '')), '[^[:alnum:]"+.-]+', ' ', 'g')), 80); v_terms text[]; v jsonb;
begin
  v_terms := case when v_q = '' then '{}' else string_to_array(v_q, ' ') end;
  p_limit := least(greatest(coalesce(p_limit, 24), 1), 60); p_offset := greatest(coalesce(p_offset, 0), 0);
  with base as (
    select p, p.id, p.brand, p.price, p.created_at, p.is_featured, p.is_popular, coalesce(p.stock_quantity, 0) > 0 and p.stock <> 'contact' as available,
      (select avg(r.rating) from public.reviews r where r.product_id = p.id and r.status = 'approved') as rating,
      coalesce((select min(case when position(t in lower(p.title)) > 0 then 3 when position(t in p.search_text || ' ' || coalesce(c.keywords, '')) > 0 then 2
        when length(t) > 3 and t !~ '[0-9]' then extensions.word_similarity(t, p.search_text || ' ' || coalesce(c.keywords, '')) else 0 end) from unnest(v_terms) t), 1) as score
    from public.products p left join public.categories c on c.id = p.category_id
    where p.is_active and (p_category is null or c.slug = p_category) and (p_ids is null or p.id = any (p_ids))
      and case p_collection when 'new' then p.is_new when 'featured' then p.is_featured when 'popular' then p.is_popular
        when 'offers' then (p.compare_at_verified and p.old_price > p.price) or exists (select 1 from public.promotions o where o.is_active and o.is_public and p.id = any (o.product_ids) and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())) else true end
  ), matched as (select * from base where score >= 0.45),
  filtered as (select * from matched where (p_brands is null or cardinality(p_brands) = 0 or lower(brand) = any (select lower(b) from unnest(p_brands) b)) and (p_min is null or price >= p_min) and (p_max is null or price <= p_max)
    and (not coalesce(p_in_stock, false) or available) and (p_min_rating is null or rating >= p_min_rating)),
  page as (select *, row_number() over (order by available desc,
      case when p_sort = 'price_asc' then price end asc, case when p_sort = 'price_desc' then price end desc, case when p_sort = 'newest' then created_at end desc, case when p_sort = 'rating' then rating end desc nulls last,
      case when p_ids is not null then array_position(p_ids, id) end, score desc, is_featured desc nulls last, is_popular desc nulls last, id desc) rn from filtered order by rn limit p_limit offset p_offset)
  select jsonb_build_object('total', (select count(*) from filtered), 'items', coalesce((select jsonb_agg(private.product_card(p) order by rn) from page), '[]'),
    'facets', jsonb_build_object('brands', coalesce((select jsonb_agg(jsonb_build_object('name', brand, 'count', n) order by brand) from (select brand, count(*) n from matched where brand is not null group by 1) b), '[]'),
      'price_min', (select floor(min(price)) from matched), 'price_max', (select ceil(max(price)) from matched), 'has_ratings', (select coalesce(bool_or(rating is not null), false) from matched))) into v;
  return v;
end $$;

create or replace function public.suggest_products(p_query text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', i->>'slug', 'title', i->>'title', 'price', i->'price', 'image', i->>'image', 'category', i->'category'->>'name')), '[]')
  from jsonb_array_elements(public.search_catalog(p_query => p_query, p_limit => 6)->'items') i where length(btrim(coalesce(p_query, ''))) >= 2;
$$;

create or replace function public.get_product(p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select private.product_card(p) || jsonb_build_object('sku', p.sku, 'description', p.description, 'images', (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements_text(coalesce(p.images, '[]') || coalesce(p.additional_images, '[]')) x where x <> coalesce(p.image, '')),
    'max_qty', least(coalesce(p.stock_quantity, 0), (select max_qty_per_line from public.store_settings)), 'updated_at', p.updated_at,
    'specs', (select coalesce(jsonb_agg(jsonb_build_object('label', l, 'value', v) order by n), '[]') from (values (1,'Processor',p.processor),(2,'Memory',p.ram),(3,'Storage',p.storage),(4,'Display',p.display),(5,'Graphics',p.gpu),(6,'Camera',p.camera),(7,'Operating system',p.operating_system)) s(n, l, v) where nullif(btrim(v), '') is not null),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.user_name, 'rating', r.rating, 'title', r.title, 'comment', r.comment, 'verified', r.verified_purchase, 'at', r.created_at) order by r.created_at desc), '[]') from (select * from public.reviews where product_id = p.id and status = 'approved' order by created_at desc limit 50) r),
    'related', (select coalesce(jsonb_agg(private.product_card(o)), '[]') from (select * from public.products x where x.category_id = p.category_id and x.id <> p.id and x.is_active order by (coalesce(x.stock_quantity, 0) > 0) desc, abs(x.price - p.price) limit 6) o))
  from public.products p where p.is_active and (p.slug = p_key or p.id = (case when p_key ~ '^[0-9]{1,15}$' then p_key::bigint else null end)) order by (p.slug = p_key) desc limit 1;
$$;

create or replace function public.get_public_offers() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'kind', kind, 'value', value, 'min_subtotal', min_subtotal, 'ends_at', ends_at) order by ends_at nulls last), '[]')
  from public.promotions where is_active and is_public and starts_at <= now() and (ends_at is null or ends_at > now());
$$;

-- ------------------------------------------------------ customer self-service
create or replace function public.submit_support_request(p_name text, p_email text, p_topic text, p_message text, p_order_ref text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ref text := replace(private.new_order_ref(), 'RV-', 'HELP-');
begin
  perform private.rate_limit('support', 5, 3600);
  if length(btrim(coalesce(p_name, ''))) < 2 or coalesce(btrim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(btrim(coalesce(p_message, ''))) < 10 then perform private.fail('SUPPORT_INVALID', 'Please enter your name, a valid email address and a message of at least 10 characters.'); end if;
  insert into public.contacts (first_name, last_name, email, subject, topic, message, order_ref, reference, user_id)
  values (left(split_part(btrim(p_name), ' ', 1), 100), left(btrim(substr(btrim(p_name), length(split_part(btrim(p_name), ' ', 1)) + 1)), 100), lower(btrim(p_email)), left(p_topic, 200), left(p_topic, 60), left(btrim(p_message), 5000), nullif(upper(left(btrim(p_order_ref), 20)), ''), v_ref, auth.uid());
  return jsonb_build_object('reference', v_ref);
end $$;

create or replace function public.request_account_deletion(p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  perform private.require_second_step();
  perform private.require_recent_auth();
  insert into public.account_requests (user_id, note) values (auth.uid(), left(p_note, 1000)) on conflict do nothing;
end $$;

create or replace function public.export_my_data() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  perform private.require_second_step();
  return jsonb_build_object('exported_at', now(), 'profile', (select to_jsonb(p) - 'role' from public.profiles p where id = auth.uid()),
    'addresses', (select coalesce(jsonb_agg(to_jsonb(a) - 'user_id'), '[]') from public.addresses a where user_id = auth.uid()), 'orders', (select coalesce(jsonb_agg(private.order_json(o.id, true) order by o.id), '[]') from public.orders o where user_id = auth.uid()),
    'reviews', (select coalesce(jsonb_agg(to_jsonb(r) - 'user_id'), '[]') from public.reviews r where user_id = auth.uid()), 'wishlist', (select coalesce(jsonb_agg(w.product_id), '[]') from public.wishlist w where user_id = auth.uid()),
    'support_requests', (select coalesce(jsonb_agg(jsonb_build_object('reference', reference, 'message', message, 'created_at', created_at)), '[]') from public.contacts where user_id = auth.uid()));
end $$;

create or replace function public.track_event(p_name text, p_dedupe_key uuid, p_visitor uuid, p_product_id bigint default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.rate_limit('events', 300, 600);
  insert into public.storefront_events (name, dedupe_key, visitor, product_id) values (p_name, p_dedupe_key, p_visitor, p_product_id) on conflict (dedupe_key) do nothing;
end $$;

-- -------------------------------------------------------------------- staff
create or replace function public.my_access() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role', p.role, 'mfa_required', x.wait, 'code_required', not public.second_step_done(), 'permissions', case when x.wait then '[]' else coalesce((select jsonb_agg(permission order by permission) from public.role_permissions r where r.role = p.role), '[]') end)
  from public.profiles p, public.store_settings s, lateral (select not public.second_step_done() or (s.require_staff_mfa and p.role <> 'customer' and coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2') wait) x where p.id = auth.uid();
$$;

create or replace function public.admin_metrics(p_days int default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 365));
begin
  perform private.require_permission('metrics.read');
  return jsonb_build_object(
    -- Revenue counts confirmed, non-demo payments only.
    'revenue', (select coalesce(sum(total), 0) from public.orders where not is_demo and payment_status in ('paid','partially_refunded') and created_at >= v_from) - (select coalesce(sum(r.amount), 0) from public.refunds r join public.orders o on o.id = r.order_id where not o.is_demo and o.payment_status = 'partially_refunded' and r.status = 'succeeded' and o.created_at >= v_from),
    'orders', (select count(*) from public.orders where not is_demo and created_at >= v_from), 'demo_orders', (select count(*) from public.orders where is_demo and created_at >= v_from), 'demo_value', (select coalesce(sum(total), 0) from public.orders where is_demo and created_at >= v_from and status not in ('cancelled','failed')),
    'customers', (select count(*) from public.profiles where role = 'customer'), 'products', (select count(*) from public.products where is_active),
    'to_fulfil', (select count(*) from public.orders where status in ('pending','paid','processing')), 'open_returns', (select count(*) from public.return_requests where status in ('requested','approved','received')),
    'open_support', (select count(*) from public.contacts where status = 'open'), 'pending_reviews', (select count(*) from public.reviews where status = 'pending'), 'open_alerts', (select count(*) from public.order_alerts where resolved_at is null),
    'low_stock', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'stock', stock_quantity) order by stock_quantity), '[]') from (select * from public.products where is_active and coalesce(stock_quantity, 0) <= 5 order by stock_quantity limit 10) x),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'orders', (select count(*) from public.orders o where o.created_at >= d and o.created_at < d + interval '1 day')) order by d), '[]') from generate_series(date_trunc('day', v_from), date_trunc('day', now()), interval '1 day') d),
    'funnel', (select coalesce(jsonb_object_agg(name, n), '{}') from (select name, count(distinct visitor) n from public.storefront_events where created_at >= v_from group by 1) f));
end $$;

create or replace function public.admin_order(p_id bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_permission('orders.read');
  return private.order_json(p_id, true) || jsonb_build_object(
    'next_statuses', (select coalesce(jsonb_agg(t.to_status), '[]') from private.order_transitions t join public.orders o on o.id = p_id and o.status = t.from_status where t.to_status in ('processing','shipped','out_for_delivery','delivered','cancelled')),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from public.payments p where order_id = p_id), 'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'outcome', outcome, 'at', received_at) order by id), '[]') from public.payment_events where order_id = p_id),
    'internal_notes', (select coalesce(jsonb_agg(jsonb_build_object('body', n.body, 'author', coalesce(p.full_name, p.email), 'at', n.created_at) order by n.id desc), '[]') from public.order_notes n left join public.profiles p on p.id = n.author_id where n.order_id = p_id),
    'emails', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'status', status, 'at', updated_at) order by id), '[]') from private.order_emails where order_id = p_id),
    'alerts', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'detail', detail, 'resolved_at', resolved_at) order by id desc), '[]') from public.order_alerts where order_id = p_id));
end $$;

create or replace function public.admin_update_order(p_id bigint, p_status text, p_note text default null, p_carrier text default null, p_tracking_number text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  perform private.require_permission(case when p_status = 'cancelled' then 'orders.cancel' else 'orders.fulfil' end);
  if p_status not in ('processing','shipped','out_for_delivery','delivered','cancelled') then perform private.fail('INVALID_TRANSITION', 'Payment and refund states are set by payment events, not by hand.'); end if;
  select * into o from public.orders where id = p_id for update;
  if p_status = 'cancelled' and o.payment_status in ('paid','partially_refunded','refund_pending') then perform private.fail('REFUND_FIRST', 'This order has been paid. Refund it in full instead; that also releases the stock.'); end if;
  if o.status = 'payment_pending' and p_status <> 'cancelled' then perform private.fail('INVALID_TRANSITION', 'Payment has not been confirmed yet.'); end if;
  if p_status = 'shipped' then update public.orders set carrier = nullif(left(btrim(p_carrier), 80), ''), tracking_number = nullif(left(btrim(p_tracking_number), 80), '') where id = p_id; end if;
  perform private.transition_order(p_id, p_status, 'staff', nullif(left(btrim(p_note), 500), ''));
  perform private.audit('order.' || p_status, 'orders', p_id::text, jsonb_build_object('from', o.status, 'to', p_status));
  return public.admin_order(p_id);
end $$;

create or replace function public.admin_add_order_note(p_id bigint, p_body text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('orders.read');
  insert into public.order_notes (order_id, body, author_id) values (p_id, btrim(p_body), auth.uid());
  return public.admin_order(p_id);
end $$;

create or replace function public.admin_resolve_alert(p_alert_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('refunds.manage');
  update public.order_alerts set resolved_at = now() where id = p_alert_id and resolved_at is null;
  perform private.audit('alert.resolved', 'order_alerts', p_alert_id::text);
end $$;

create or replace function public.admin_confirm_cash_received(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  perform private.require_permission('refunds.manage');
  select * into o from public.orders where id = p_id for update;
  if o.payment_method <> 'cod' or o.payment_status not in ('due_on_delivery','pending') or o.is_demo or o.status in ('cancelled','failed') then perform private.fail('INVALID_TRANSITION', 'Cash can only be confirmed for an open cash-on-delivery order.'); end if;
  insert into public.payments (order_id, provider, provider_ref, amount, currency, status) values (p_id, 'cash', o.public_ref, o.total, o.currency, 'succeeded');
  update public.orders set payment_status = 'paid', paid_at = now(), updated_at = now() where id = p_id;
  perform private.audit('order.cash_received', 'orders', p_id::text, jsonb_build_object('amount', o.total));
  return public.admin_order(p_id);
end $$;

-- Records the intent and checks the limit under a lock. Card refunds are then executed by the payment server
-- using the refund id as the provider idempotency key; cash refunds are complete once staff confirm them here.
create or replace function public.admin_request_refund(p_id bigint, p_amount numeric, p_reason text, p_idempotency_key uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders; r public.refunds; v_taken numeric; v_provider text;
begin
  perform private.require_permission('refunds.manage'); perform private.require_recent_auth();
  select * into o from public.orders where id = p_id for update;
  if o.id is null then perform private.fail('ORDER_NOT_FOUND', 'Order not found.'); end if;
  select * into r from public.refunds where idempotency_key = p_idempotency_key;
  if r.id is not null then return jsonb_build_object('refund_id', r.id, 'provider', r.provider, 'status', r.status, 'replayed', true); end if;
  if o.is_demo or o.payment_status not in ('paid','partially_refunded','refund_pending') then perform private.fail('NOTHING_TO_REFUND', 'No money was taken for this order, so there is nothing to refund.'); end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then perform private.fail('REFUND_INVALID', 'Enter a valid refund amount.'); end if;
  select coalesce(sum(amount), 0) into v_taken from public.refunds where order_id = p_id and status <> 'failed';
  if v_taken + p_amount > o.total then perform private.fail('REFUND_TOO_LARGE', format('Only %s %s is left to refund.', o.total - v_taken, o.currency)); end if;
  select provider into v_provider from public.payments where order_id = p_id and status in ('succeeded','disputed') order by id limit 1;
  insert into public.refunds (order_id, amount, reason, provider, status, idempotency_key, requested_by) values (p_id, p_amount, left(coalesce(nullif(btrim(p_reason), ''), 'Not given'), 500), v_provider, case when v_provider = 'cash' then 'succeeded' else 'requested' end, p_idempotency_key, auth.uid()) returning * into r;
  perform private.settle_refunds(p_id);
  perform private.audit('order.refund_requested', 'orders', p_id::text, jsonb_build_object('amount', p_amount, 'reason', p_reason, 'refund_id', r.id));
  return jsonb_build_object('refund_id', r.id, 'provider', r.provider, 'status', r.status, 'replayed', false);
end $$;

create or replace function public.admin_adjust_stock(p_product_id bigint, p_delta int, p_reason text) returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  perform private.require_permission('inventory.write');
  if p_delta = 0 or abs(p_delta) > 100000 or length(btrim(coalesce(p_reason, ''))) < 3 then perform private.fail('STOCK_INVALID', 'Enter a non-zero change and a reason.'); end if;
  select coalesce(stock_quantity, 0) + p_delta into v from public.products where id = p_product_id for update;
  if v is null then perform private.fail('PRODUCT_NOT_FOUND', 'Product not found.'); end if;
  if v < 0 then perform private.fail('STOCK_INVALID', format('Only %s in stock, so it cannot be reduced by %s.', v - p_delta, -p_delta)); end if;
  perform set_config('app.stock_reason', 'adjustment', true), set_config('app.stock_note', left(btrim(p_reason), 300), true);
  update public.products set stock_quantity = v where id = p_product_id;
  perform set_config('app.stock_reason', '', true), set_config('app.stock_note', '', true);
  return v;
end $$;

create or replace function public.admin_moderate_review(p_id bigint, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('reviews.moderate');
  update public.reviews set status = p_status where id = p_id;
  perform private.audit('review.' || p_status, 'reviews', p_id::text);
end $$;

create or replace function public.admin_update_return(p_id bigint, p_status text, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v public.return_requests;
begin
  perform private.require_permission('refunds.manage');
  select * into v from public.return_requests where id = p_id for update;
  if not coalesce((v.status, p_status) in (('requested','approved'),('requested','rejected'),('approved','received'),('approved','closed'),('received','closed')), false) then perform private.fail('INVALID_TRANSITION', 'That is not a valid next step for this return.'); end if;
  update public.return_requests set status = p_status, resolution_note = coalesce(nullif(left(btrim(p_note), 1000), ''), resolution_note), updated_at = now() where id = p_id;
  perform private.audit('return.' || p_status, 'return_requests', p_id::text);
end $$;

create or replace function public.admin_customers(p_search text default null, p_limit int default 25, p_offset int default 0) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_permission('customers.read');
  return (with m as (select p.* from public.profiles p where nullif(btrim(p_search), '') is null or p.email ilike '%' || btrim(p_search) || '%' or p.full_name ilike '%' || btrim(p_search) || '%')
    select jsonb_build_object('total', (select count(*) from m), 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (select id, email, full_name, role, created_at, (select count(*) from public.orders o where o.user_id = m.id) orders,
      exists (select 1 from public.account_requests a where a.user_id = m.id and a.status = 'open') deletion_requested from m order by created_at desc limit least(p_limit, 100) offset greatest(p_offset, 0)) x), '[]')));
end $$;

create or replace function public.admin_set_role(p_user_id uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('staff.manage'); perform private.require_recent_auth();
  update public.profiles set role = p_role, updated_at = now() where id = p_user_id;
  if not found then perform private.fail('NOT_FOUND', 'Account not found.'); end if;
end $$;
-- Applies to every path that changes a role, including direct table updates.
create or replace function public.protect_role_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role is distinct from old.role then
    if new.id = auth.uid() then raise exception 'You cannot change your own role.' using hint = 'OWN_ROLE'; end if;
    perform pg_advisory_xact_lock(hashtextextended('admin-role-change', 0));
    if old.role = 'admin' and (select count(*) from public.profiles where role = 'admin' and id <> old.id) = 0 then raise exception 'The store must keep at least one administrator.' using hint = 'LAST_ADMIN'; end if;
    perform private.audit('staff.role_changed', 'profiles', new.id::text, jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  return new;
end $$;
create trigger protect_role_change before update of role on public.profiles for each row execute function public.protect_role_change();

create or replace function private.go_live_blockers() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(m) filter (where not ok), '[]') from public.store_settings s cross join lateral (values
    (nullif(btrim(s.legal_entity_name), '') is not null and nullif(btrim(s.postal_address), '') is not null, 'Add the legal business name and postal address.'), (nullif(btrim(s.support_email), '') is not null, 'Add a support email address.'),
    (s.policies_confirmed, 'Confirm that the legal and policy pages match how the business operates.'), (s.return_window_days is not null, 'Set the return window.'), (s.tax_configuration_confirmed, 'Confirm the tax configuration.'), (s.catalog_confirmed, 'Confirm that products, prices, stock and images are real and licensed.'),
    (s.card_enabled or s.cod_enabled, 'Enable at least one payment method.'), (not s.card_enabled or s.payment_webhook_confirmed, 'Verify the payment provider webhook.'), (s.require_staff_mfa, 'Require two-step verification for staff.'),
    (exists (select 1 from public.shipping_methods where is_active and is_verified), 'Verify at least one shipping method.')) v(ok, m);
$$;
create or replace function public.admin_settings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin perform private.require_permission('settings.manage'); return (select to_jsonb(s) - 'id' || jsonb_build_object('go_live_blockers', private.go_live_blockers()) from public.store_settings s); end $$;

create or replace function public.admin_update_settings(p_changes jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_bad text; s public.store_settings;
begin
  perform private.require_permission('settings.manage'); perform private.require_recent_auth();
  select string_agg(k, ', ') into v_bad from jsonb_object_keys(p_changes) k where k not in ('payment_mode','cod_enabled','card_enabled','guest_checkout_enabled','reservation_minutes','return_window_days','max_qty_per_line','legal_entity_name','postal_address','support_email','support_phone','support_hours',
    'tax_configuration_confirmed','policies_confirmed','payment_webhook_confirmed','order_emails_confirmed','catalog_confirmed','require_staff_mfa');
  if v_bad is not null then perform private.fail('SETTINGS_INVALID', 'Unknown settings: ' || v_bad); end if;
  if (p_changes->>'require_staff_mfa')::boolean and coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then perform private.fail('MFA_FIRST', 'Turn on two-step verification for your own account and sign in with it first, or you would lock yourself out.'); end if;
  select * into s from public.store_settings for update;
  s := jsonb_populate_record(s, p_changes); s.updated_at := now();
  update public.store_settings set (payment_mode, cod_enabled, card_enabled, guest_checkout_enabled, reservation_minutes, return_window_days, max_qty_per_line, legal_entity_name, postal_address, support_email, support_phone, support_hours, tax_configuration_confirmed, policies_confirmed, payment_webhook_confirmed, order_emails_confirmed, catalog_confirmed, require_staff_mfa, updated_at)
    = (s.payment_mode, s.cod_enabled, s.card_enabled, s.guest_checkout_enabled, s.reservation_minutes, s.return_window_days, s.max_qty_per_line, s.legal_entity_name, s.postal_address, s.support_email, s.support_phone, s.support_hours, s.tax_configuration_confirmed, s.policies_confirmed, s.payment_webhook_confirmed, s.order_emails_confirmed, s.catalog_confirmed, s.require_staff_mfa, s.updated_at)
    where store_settings.id;  -- the hosted API refuses any UPDATE or DELETE without WHERE
  if s.payment_mode = 'live' and private.go_live_blockers() <> '[]' then perform private.fail('NOT_READY', 'The store is not ready to take real orders yet.', private.go_live_blockers()); end if;
  perform private.audit('settings.updated', 'store_settings', 'store', p_changes);
  return public.admin_settings();
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('get_storefront','search_catalog','suggest_products','get_product','get_public_offers','submit_support_request','track_event','request_account_deletion','export_my_data','my_access','has_permission','is_end_user_request') or (p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%') loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
    if f.proname in ('get_storefront','search_catalog','suggest_products','get_product','get_public_offers','submit_support_request','track_event','has_permission','is_end_user_request') then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype and p.proname in ('normalise_product','log_stock_change','default_order_fields','prepare_review','audit_row_change','protect_role_change') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
