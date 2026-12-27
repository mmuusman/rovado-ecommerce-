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

-- Grants as observed (note anon INSERT on orders/order_items and TRUNCATE everywhere).
grant select, references, trigger, truncate on all tables in schema public to anon;
grant select, insert, update, delete, references, trigger, truncate on all tables in schema public to authenticated;
grant insert on public.orders, public.order_items, public.contacts to anon;
grant usage, select on all sequences in schema public to anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''), 'customer')
  on conflict (id) do update set email = excluded.email, full_name = coalesce(excluded.full_name, profiles.full_name);
  return new;
exception when others then
  raise warning 'handle_new_user failed: %', sqlerrm;
  return new;
end $$;

create function public.auto_confirm_user() returns trigger language plpgsql security definer as $$
begin
  new.email_confirmed_at := now();
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
create trigger on_auth_user_created_auto_confirm before insert on auth.users for each row execute function public.auto_confirm_user();

create function public.get_order_details(p_order_id bigint) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_order jsonb; v_items jsonb;
begin
  select to_jsonb(o.*) into v_order from public.orders o where o.id = p_order_id;
  if v_order is null then return null; end if;
  select jsonb_agg(to_jsonb(oi.*)) into v_items from public.order_items oi where oi.order_id = p_order_id;
  return v_order || jsonb_build_object('order_items', coalesce(v_items, '[]'::jsonb));
end $$;

create function public.update_order_status_admin(p_order_id bigint, p_status text, p_delivery_status text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_updated record; v_del_status text := coalesce(p_delivery_status, p_status);
begin
  update public.orders set status = p_status, delivery_status = v_del_status, updated_at = now()
  where id = p_order_id returning * into v_updated;
  if not found then return jsonb_build_object('success', false, 'error', 'Order not found'); end if;
  return jsonb_build_object('success', true, 'order_id', v_updated.id, 'status', v_updated.status, 'delivery_status', v_updated.delivery_status);
end $$;

-- Condensed from the live body; the trust decisions are unchanged: caller-chosen
-- user id for anon, caller-supplied price for unknown products, "paid" on request,
-- and an unlocked read of stock before the decrement.
create function public.create_order_secure(p_user_id uuid, p_items jsonb, p_billing jsonb, p_payment_method text default 'stripe',
  p_notes text default '', p_transaction jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v_item jsonb; v_id bigint; v_qty int; v_p record; v_sub numeric := 0; v_order_id bigint; v_uid uuid;
  v_status text := 'pending'; v_pay text := 'pending'; v_order jsonb; v_items jsonb; v_ship numeric; v_tax numeric;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'Cart is empty. Cannot create order.'; end if;
  select id into v_uid from auth.users where id = p_user_id;
  if auth.uid() is not null then v_uid := auth.uid(); end if;
  if p_payment_method = 'stripe' or (p_transaction->>'status') = 'succeeded' then v_status := 'processing'; v_pay := 'paid'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_id := case when (v_item->>'id') ~ '^[0-9]+$' then (v_item->>'id')::bigint end;
    v_qty := greatest(1, coalesce((v_item->>'qty')::int, 1));
    select * into v_p from public.products where id = v_id;
    if found then
      if v_p.stock = 'out' or v_p.stock_quantity < v_qty then raise exception 'Product "%" is out of stock or does not have sufficient quantity available.', v_p.title; end if;
      v_sub := v_sub + v_p.price * v_qty;
    else v_sub := v_sub + coalesce((v_item->>'price')::numeric, 0) * v_qty; end if;
  end loop;
  v_ship := round(v_sub * 0.01, 2); v_tax := round(v_sub * 0.02, 2);
  insert into public.orders (user_id, subtotal, shipping, tax, total, status, payment_method, payment_status, delivery_status, billing, notes)
  values (v_uid, v_sub, v_ship, v_tax, v_sub + v_ship + v_tax, v_status, p_payment_method, v_pay, 'processing',
    coalesce(p_billing, '{}') || jsonb_build_object('transaction', p_transaction), coalesce(p_notes, '')) returning id into v_order_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_id := case when (v_item->>'id') ~ '^[0-9]+$' then (v_item->>'id')::bigint end;
    v_qty := greatest(1, coalesce((v_item->>'qty')::int, 1));
    select * into v_p from public.products where id = v_id;
    if found then
      insert into public.order_items (order_id, product_id, title, price, qty, image) values (v_order_id, v_id, v_p.title, v_p.price, v_qty, v_p.image);
      update public.products set stock_quantity = greatest(0, coalesce(stock_quantity, 0) - v_qty),
        stock = case when greatest(0, coalesce(stock_quantity, 0) - v_qty) = 0 then 'out' else 'in' end where id = v_id;
    else
      insert into public.order_items (order_id, title, price, qty) values (v_order_id, coalesce(v_item->>'title', 'Product Item'), coalesce((v_item->>'price')::numeric, 0), v_qty);
    end if;
  end loop;
  select to_jsonb(o.*) into v_order from public.orders o where id = v_order_id;
  select jsonb_agg(to_jsonb(oi.*)) into v_items from public.order_items oi where order_id = v_order_id;
  return jsonb_build_object('success', true, 'order_id', v_order_id, 'order', v_order, 'items', v_items);
end $$;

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

insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;
create policy "avatars delete for authenticated" on storage.objects for delete to authenticated using (bucket_id = 'avatars');
create policy avatars_delete_auth on storage.objects for delete to authenticated using (bucket_id = 'avatars');
create policy "avatars insert for authenticated" on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
create policy avatars_insert_auth on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
create policy avatars_select_public on storage.objects for select using (bucket_id = 'avatars');
create policy "avatars update for authenticated" on storage.objects for update to authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
create policy avatars_update_auth on storage.objects for update to authenticated using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
