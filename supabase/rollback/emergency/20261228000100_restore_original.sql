-- =============================================================================
-- EMERGENCY ONLY. Puts the database back exactly as it was before 20261228000100,
-- INCLUDING every security hole: anyone can read and change orders again.
-- Use it only if the shop is unusable after the migration, and re-apply the fix quickly.
-- Orders, products and accounts created since are kept. Run as one transaction.
-- Proven by tests/db/10-lockdown-safety.test.mjs to match live-catalog.json exactly.
-- =============================================================================
set local lock_timeout = '5s';
do $$ begin
  if to_regclass('public.store_settings') is not null then raise exception 'Later migrations are installed. Undo those first (supabase/rollback, newest first).'; end if;
end $$;

drop trigger if exists guard_profile_privileges on public.profiles;
drop trigger if exists strip_review_email on public.reviews;
drop function if exists public.guard_profile_privileges();
drop function if exists public.strip_review_email();

CREATE OR REPLACE FUNCTION public.update_order_status_admin(p_order_id bigint, p_status text, p_delivery_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_updated record;
  v_del_status text := COALESCE(p_delivery_status, p_status);
BEGIN
  UPDATE public.orders
  SET 
    status = p_status,
    delivery_status = v_del_status,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Order not found');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_updated.id,
    'status', v_updated.status,
    'delivery_status', v_updated.delivery_status
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_order_details(p_order_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order jsonb;
  v_items jsonb;
BEGIN
  SELECT to_jsonb(o.*) INTO v_order FROM public.orders o WHERE o.id = p_order_id;
  IF v_order IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_agg(to_jsonb(oi.*)) INTO v_items FROM public.order_items oi WHERE oi.order_id = p_order_id;

  RETURN v_order || jsonb_build_object('order_items', COALESCE(v_items, '[]'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_order_secure(p_user_id uuid, p_items jsonb, p_billing jsonb, p_payment_method text DEFAULT 'stripe'::text, p_notes text DEFAULT ''::text, p_transaction jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item jsonb;
  v_prod_id bigint;
  v_qty int;
  v_prod_row record;
  v_subtotal numeric := 0;
  v_shipping numeric := 0;
  v_tax numeric := 0;
  v_total numeric := 0;
  v_order_id bigint;
  v_status text := 'pending';
  v_payment_status text := 'pending';
  v_delivery_status text := 'processing';
  v_enriched_billing jsonb;
  v_order_json jsonb;
  v_items_result jsonb := '[]'::jsonb;
  v_valid_user_id uuid := NULL;
BEGIN
  -- Validate items exist
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty. Cannot create order.';
  END IF;

  -- Validate user_id against auth.users if provided
  IF p_user_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
      v_valid_user_id := p_user_id;
    END IF;
  END IF;

  -- If caller is authenticated, prefer auth.uid()
  IF auth.uid() IS NOT NULL THEN
    v_valid_user_id := auth.uid();
  END IF;

  -- Determine statuses
  IF p_payment_method = 'stripe' OR (p_transaction->>'status') = 'succeeded' THEN
    v_status := 'processing';
    v_payment_status := 'paid';
  ELSE
    v_status := 'pending';
    v_payment_status := 'pending';
  END IF;

  -- Calculate subtotal from authoritative product records in DB and validate stock
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_prod_id := NULL;
    IF (v_item->>'id') ~ '^[0-9]+$' THEN
      v_prod_id := (v_item->>'id')::bigint;
    ELSIF (v_item->>'product_id') ~ '^[0-9]+$' THEN
      v_prod_id := (v_item->>'product_id')::bigint;
    END IF;

    v_qty := GREATEST(1, COALESCE((v_item->>'qty')::int, 1));

    IF v_prod_id IS NOT NULL THEN
      SELECT * INTO v_prod_row FROM public.products WHERE id = v_prod_id;
      IF FOUND THEN
        IF v_prod_row.stock = 'out' OR (v_prod_row.stock_quantity IS NOT NULL AND v_prod_row.stock_quantity < v_qty) THEN
          RAISE EXCEPTION 'Product "%" is out of stock or does not have sufficient quantity available.', COALESCE(v_prod_row.title, v_prod_row.name, 'Selected Item');
        END IF;
        v_subtotal := v_subtotal + (v_prod_row.price * v_qty);
      ELSE
        v_subtotal := v_subtotal + (COALESCE((v_item->>'price')::numeric, 0) * v_qty);
      END IF;
    ELSE
      v_subtotal := v_subtotal + (COALESCE((v_item->>'price')::numeric, 0) * v_qty);
    END IF;
  END LOOP;

  -- Calculate shipping and tax matching the exact store formula
  v_shipping := ROUND(v_subtotal * 0.01, 2);
  v_tax := ROUND(v_subtotal * 0.02, 2);
  v_total := ROUND(v_subtotal + v_shipping + v_tax, 2);

  -- Embed transaction record in billing json
  v_enriched_billing := COALESCE(p_billing, '{}'::jsonb) || jsonb_build_object(
    'transaction', p_transaction,
    'payment_method', p_payment_method,
    'payment_status', v_payment_status,
    'subtotal', v_subtotal,
    'shipping', v_shipping,
    'tax', v_tax,
    'total', v_total
  );

  -- Insert order
  INSERT INTO public.orders (
    user_id,
    subtotal,
    shipping,
    tax,
    total,
    status,
    payment_method,
    payment_status,
    delivery_status,
    billing,
    notes,
    created_at,
    updated_at
  ) VALUES (
    v_valid_user_id,
    v_subtotal,
    v_shipping,
    v_tax,
    v_total,
    v_status,
    p_payment_method,
    v_payment_status,
    v_delivery_status,
    v_enriched_billing,
    COALESCE(p_notes, ''),
    now(),
    now()
  )
  RETURNING id INTO v_order_id;

  -- Insert order items with authoritative snapshots and decrement stock
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_prod_id := NULL;
    IF (v_item->>'id') ~ '^[0-9]+$' THEN
      v_prod_id := (v_item->>'id')::bigint;
    ELSIF (v_item->>'product_id') ~ '^[0-9]+$' THEN
      v_prod_id := (v_item->>'product_id')::bigint;
    END IF;

    v_qty := GREATEST(1, COALESCE((v_item->>'qty')::int, 1));

    IF v_prod_id IS NOT NULL THEN
      SELECT * INTO v_prod_row FROM public.products WHERE id = v_prod_id;
      IF FOUND THEN
        INSERT INTO public.order_items (
          order_id,
          product_id,
          title,
          price,
          qty,
          image
        ) VALUES (
          v_order_id,
          v_prod_row.id,
          COALESCE(v_prod_row.title, v_prod_row.name),
          v_prod_row.price,
          v_qty,
          COALESCE(v_prod_row.image, v_item->>'image')
        );

        -- Decrement stock and update availability
        UPDATE public.products
        SET
          stock_quantity = GREATEST(0, COALESCE(stock_quantity, 0) - v_qty),
          stock = CASE WHEN GREATEST(0, COALESCE(stock_quantity, 0) - v_qty) = 0 THEN 'out' ELSE 'in' END,
          updated_at = now()
        WHERE id = v_prod_id;
      ELSE
        INSERT INTO public.order_items (
          order_id,
          product_id,
          title,
          price,
          qty,
          image
        ) VALUES (
          v_order_id,
          NULL,
          COALESCE(v_item->>'title', v_item->>'name', 'Product Item'),
          COALESCE((v_item->>'price')::numeric, 0),
          v_qty,
          v_item->>'image'
        );
      END IF;
    ELSE
      INSERT INTO public.order_items (
        order_id,
        product_id,
        title,
        price,
        qty,
        image
      ) VALUES (
        v_order_id,
        NULL,
        COALESCE(v_item->>'title', v_item->>'name', 'Product Item'),
        COALESCE((v_item->>'price')::numeric, 0),
        v_qty,
        v_item->>'image'
      );
    END IF;
  END LOOP;

  -- Build order result object
  SELECT to_jsonb(o.*) INTO v_order_json
  FROM public.orders o
  WHERE o.id = v_order_id;

  SELECT jsonb_agg(to_jsonb(oi.*)) INTO v_items_result
  FROM public.order_items oi
  WHERE oi.order_id = v_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order', v_order_json,
    'items', v_items_result
  );
END;
$function$;

drop function if exists public.is_end_user_request();
alter function public.auto_confirm_user() reset search_path;
grant execute on all functions in schema public to public;  -- as it was; naming roles here would outlive a later re-apply

grant select, references, trigger, truncate, maintain on all tables in schema public to anon;
grant insert on public.orders, public.order_items to anon;
grant all on all tables in schema public to authenticated;
revoke delete on public.order_items from authenticated;

create policy order_items_insert on public.order_items for insert with check (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or is_admin())));
create policy orders_insert on public.orders for insert with check (auth.uid() = user_id or is_admin());
create policy orders_admin_update on public.orders for update using (is_admin());
alter table public.orders alter column payment_status set default 'paid';
alter table public.products drop constraint if exists products_stock_not_negative;

drop policy if exists avatars_own_folder on storage.objects;
create policy "avatars delete for authenticated" on storage.objects for delete to authenticated using (bucket_id = 'avatars');
create policy avatars_delete_auth on storage.objects for delete to authenticated using (bucket_id = 'avatars');
create policy "avatars insert for authenticated" on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
create policy avatars_insert_auth on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
create policy avatars_select_public on storage.objects for select using (bucket_id = 'avatars');
create policy "avatars update for authenticated" on storage.objects for update to authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
create policy avatars_update_auth on storage.objects for update to authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
update storage.buckets set allowed_mime_types = null where id = 'avatars';

-- The addresses go back exactly as they were. The table that kept them is removed only once every one is back.
update public.reviews r set user_email = k.user_email from private.review_emails k where k.review_id = r.id;
do $$ begin
  if exists (select 1 from private.review_emails k join public.reviews r on r.id = k.review_id where r.user_email is distinct from k.user_email) then
    raise exception 'Stopped: a reviewer''s email could not be put back. Nothing was changed.';
  end if;
  drop table private.review_emails;
  if not exists (select 1 from pg_class where relnamespace = 'private'::regnamespace) and not exists (select 1 from pg_proc where pronamespace = 'private'::regnamespace) then drop schema private; end if;
end $$;
