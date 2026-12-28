-- =============================================================================
-- Baseline: the public schema exactly as it existed on the hosted project on
-- 2026-12-28, captured from pg_catalog. The hosted database had no recorded
-- migrations, so this file exists to make local/CI databases reproducible.
--
-- DO NOT run this against the hosted project. Mark it as already applied:
--   supabase migration repair --status applied 20260923000000
--
-- It deliberately includes the insecure function bodies and policies that were
-- live, so tests can prove the next migration closes them.
-- =============================================================================

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text, full_name text, phone text, avatar_url text,
  role text not null default 'customer' check (role = any (array['customer','admin'])),
  created_at timestamptz default now(), updated_at timestamptz default now()
);

create table public.products (
  id bigserial primary key,
  title text not null, description text, image text, images jsonb default '[]',
  price numeric not null default 0, old_price numeric, badge text, is_new boolean default false,
  rating integer, reviews integer, shipping text, stock text, save text, category text, brand text, sku text,
  tags text[] default '{}', is_active boolean default true, created_at timestamptz default now(),
  name text, slug text, short_description text, sale_price numeric, stock_quantity integer default 25,
  ram text, storage text, processor text, display text, operating_system text, gpu text, camera text,
  additional_images jsonb default '[]', is_featured boolean default false, is_best_seller boolean default false,
  is_popular boolean default false, is_deal boolean default false, updated_at timestamptz default now()
);
create index products_category_idx on public.products (category);
create index products_active_idx on public.products (is_active);

create table public.categories (
  id serial primary key, name text not null, slug text not null unique, description text, image text, icon text,
  is_active boolean default true, created_at timestamptz default now()
);

create table public.orders (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  subtotal numeric not null default 0, shipping numeric not null default 0,
  tax numeric not null default 0, total numeric not null default 0,
  status text not null default 'pending' check (status = any (array['pending','processing','paid','shipped','out_for_delivery','delivered','cancelled'])),
  payment_method text, billing jsonb, notes text, created_at timestamptz default now(),
  payment_status text default 'paid', delivery_status text default 'processing', updated_at timestamptz default now(),
  constraint orders_user_id_profiles_fk foreign key (user_id) references public.profiles(id) on delete set null
);
create index orders_user_idx on public.orders (user_id);

create table public.order_items (
  id bigserial primary key,
  order_id bigint, product_id bigint, title text, price numeric, qty integer, image text,
  constraint fk_order_items_orders foreign key (order_id) references public.orders(id) on delete cascade
);

create table public.reviews (
  id bigserial primary key,
  product_id bigint references public.products(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  user_name text, user_email text, rating integer not null check (rating >= 1 and rating <= 5),
  title text, comment text not null, created_at timestamptz default now(), updated_at timestamptz default now()
);
create index reviews_product_idx on public.reviews (product_id);
create index reviews_user_idx on public.reviews (user_id);

create table public.contacts (
  id bigserial primary key, first_name text not null, last_name text not null, email text not null,
  phone text, country text, subject text, message text not null, subscribe boolean default false,
  created_at timestamptz default now()
);

create table public.wishlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id bigint not null references public.products(id) on delete cascade,
  created_at timestamptz default now(), unique (user_id, product_id)
);

create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null, phone text, address_line text not null, city text not null, state text,
  postal_code text not null, country text not null default 'United States', is_default boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()), updated_at timestamptz not null default timezone('utc', now())
);

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.categories enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.reviews enable row level security;
alter table public.contacts enable row level security;
alter table public.wishlist enable row level security;
alter table public.addresses enable row level security;

-- Grants as observed (note anon INSERT on orders/order_items, TRUNCATE everywhere, and service_role without read or write).
grant select, references, trigger, truncate, maintain on all tables in schema public to anon;
grant insert on public.orders, public.order_items, public.contacts to anon;
grant all on all tables in schema public to authenticated;
revoke delete on public.order_items from authenticated;
grant references, trigger, truncate, maintain on all tables in schema public to service_role;
grant all on public.profiles, public.categories, public.reviews, public.contacts, public.wishlist, public.addresses to supabase_auth_admin;
grant usage, select on all sequences in schema public to authenticated;
grant usage, select on sequence public.orders_id_seq, public.order_items_id_seq, public.products_id_seq, public.reviews_id_seq, public.contacts_id_seq to anon;
grant usage, select on sequence public.orders_id_seq, public.order_items_id_seq, public.products_id_seq to supabase_auth_admin;
-- New tables are readable by anon and writable by authenticated unless a migration revokes it.
alter default privileges in schema public grant all on tables to authenticated, supabase_auth_admin;
alter default privileges in schema public grant select, references, trigger, truncate, maintain on tables to anon;
alter default privileges in schema public grant references, trigger, truncate, maintain on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- Function bodies exactly as returned by pg_get_functiondef.
CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    'customer'
  )
  on conflict (id) do update
  set 
    email = excluded.email,
    full_name = coalesce(excluded.full_name, profiles.full_name);
  return new;
exception
  when others then
    raise warning 'handle_new_user failed: %', sqlerrm;
    return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.auto_confirm_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  NEW.email_confirmed_at := now();
  RETURN NEW;
END;
$function$;

-- The hosted project also has: create event trigger ensure_rls on ddl_command_end execute function public.rls_auto_enable();
-- Creating it needs a superuser, so the local test harness adds it.
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
create trigger on_auth_user_created_auto_confirm before insert on auth.users for each row execute function public.auto_confirm_user();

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
-- Granted by name on live, not only through PUBLIC. Found when the security migration was applied there.
grant execute on function public.create_order_secure(uuid, jsonb, jsonb, text, text, jsonb) to service_role;

-- Policies as observed.
create policy "Users can delete own addresses" on public.addresses for delete using (auth.uid() = user_id);
create policy "Users can insert own addresses" on public.addresses for insert with check (auth.uid() = user_id);
create policy "Users can view own addresses" on public.addresses for select using (auth.uid() = user_id);
create policy "Users can update own addresses" on public.addresses for update using (auth.uid() = user_id);
create policy "Public can view active categories" on public.categories for select using (is_active = true);
create policy "Anyone can submit contact" on public.contacts for insert to anon, authenticated with check (true);
create policy "Admins can read contacts" on public.contacts for select to authenticated using (is_admin());
create policy order_items_insert on public.order_items for insert with check (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or is_admin())));
create policy order_items_select on public.order_items for select using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or is_admin())));
create policy orders_insert on public.orders for insert with check (auth.uid() = user_id or is_admin());
create policy orders_select on public.orders for select using (auth.uid() = user_id or is_admin());
create policy orders_admin_update on public.orders for update using (is_admin());
create policy products_admin_all on public.products for all using (is_admin()) with check (is_admin());
create policy products_select_all on public.products for select using (true);
create policy profiles_admin_all on public.profiles for all using (is_admin()) with check (is_admin());
create policy profiles_insert_own on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy profiles_select on public.profiles for select using (auth.uid() = id or is_admin());
create policy profiles_update_own on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users can delete own review" on public.reviews for delete to authenticated using (auth.uid() = user_id);
create policy "Users can create own review" on public.reviews for insert to authenticated with check (auth.uid() = user_id);
create policy "Anyone can read reviews" on public.reviews for select using (true);
create policy "Users can update own review" on public.reviews for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete from own wishlist" on public.wishlist for delete to authenticated using (auth.uid() = user_id);
create policy "Users can insert into own wishlist" on public.wishlist for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can view own wishlist" on public.wishlist for select to authenticated using (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit) values ('avatars', 'avatars', true, 5242880) on conflict (id) do nothing;
create policy "avatars delete for authenticated" on storage.objects for delete to authenticated using (bucket_id = 'avatars');
create policy avatars_delete_auth on storage.objects for delete to authenticated using (bucket_id = 'avatars');
create policy "avatars insert for authenticated" on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
create policy avatars_insert_auth on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
create policy avatars_select_public on storage.objects for select using (bucket_id = 'avatars');
create policy "avatars update for authenticated" on storage.objects for update to authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
create policy avatars_update_auth on storage.objects for update to authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
