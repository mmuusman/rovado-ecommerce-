-- =============================================================================
-- P0 security lockdown.
--
-- Safe to apply on its own BEFORE the new frontend ships: every function keeps
-- its name, arguments and result shape, so the currently deployed site works.
-- Intended behaviour changes: attacks proven in tests/db/01-live-holes.test.mjs
-- are refused, and simulated card orders are recorded as 'simulated', not 'paid'.
--
-- Rollback: supabase/rollback/20261228000100_security_lockdown.down.sql (keeps the holes closed)
--           supabase/rollback/emergency/20261228000100_restore_original.sql (exactly as before, holes included)
--
-- All or nothing. It must run as one transaction, as Supabase migrations and psql -1 do. It fingerprints every
-- business table first and cancels itself at the end if a single value differs from what is intended.
-- Nothing stored is discarded: the one value it takes out of public view is moved, not cleared (section 7).
-- =============================================================================

set local lock_timeout = '5s';  -- give up rather than hold up shoppers if the tables are busy
lock table public.products, public.orders, public.order_items, public.profiles, public.reviews, public.categories,
  public.wishlist, public.addresses, public.contacts in share row exclusive mode;

create function pg_temp.business_data() returns table (name text, row_count bigint, fingerprint text) language plpgsql as $$
declare t text;
begin
  foreach t in array array['products','orders','order_items','profiles','reviews','categories','wishlist','addresses','contacts'] loop
    -- user_email is the one value this migration moves (section 7). It is compared separately at the end.
    return query execute format('select %L, count(*), md5(coalesce(string_agg(md5((to_jsonb(x) - ''user_email'')::text), '''' order by md5((to_jsonb(x) - ''user_email'')::text)), '''')) from public.%I x', t, t);
  end loop;
  return query select 'auth.users', count(*), md5(coalesce(string_agg(u.id::text || coalesce(u.email, ''), '' order by u.id), '')) from auth.users u;
  return query select 'storage.objects', count(*), md5(coalesce(string_agg(o.id::text || o.name, '' order by o.id), '')) from storage.objects o;
end $$;
create temp table lockdown_before on commit drop as select * from pg_temp.business_data();
create temp table lockdown_emails on commit drop as select id, user_email from public.reviews where user_email is not null;

-- True only for a request arriving through the public API as a shopper.
create or replace function public.is_end_user_request() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.role(), '') in ('anon', 'authenticated');
$$;

-- 1. Privilege escalation: customers could UPDATE profiles.role on their own row.
create or replace function public.guard_profile_privileges() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_end_user_request() or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.role := 'customer';
  elsif new.role is distinct from old.role then
    raise exception 'You are not allowed to change account roles.' using errcode = '42501';
  else
    new.email := old.email;  -- mirrors auth.users; staff rely on it to identify people
  end if;
  return new;
end $$;
drop trigger if exists guard_profile_privileges on public.profiles;
create trigger guard_profile_privileges before insert or update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- Deleting a profile left the login active and detached its orders.
revoke delete on public.profiles from anon, authenticated;

-- 2. Order status could be changed by anyone, without signing in.
create or replace function public.update_order_status_admin(p_order_id bigint, p_status text, p_delivery_status text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_updated record; v_del_status text := coalesce(p_delivery_status, p_status);
begin
  if public.is_end_user_request() and not public.is_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  update public.orders set status = p_status, delivery_status = v_del_status, updated_at = now()
  where id = p_order_id returning * into v_updated;
  if not found then return jsonb_build_object('success', false, 'error', 'Order not found'); end if;
  return jsonb_build_object('success', true, 'order_id', v_updated.id, 'status', v_updated.status, 'delivery_status', v_updated.delivery_status);
end $$;

-- 3. Any order, including name, address and phone, was readable by id.
create or replace function public.get_order_details(p_order_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order jsonb; v_items jsonb;
begin
  select to_jsonb(o.*) into v_order from public.orders o
  where o.id = p_order_id and (o.user_id = auth.uid() or public.is_admin() or not public.is_end_user_request());
  if v_order is null then return null; end if;
  select jsonb_agg(to_jsonb(oi.*)) into v_items from public.order_items oi where oi.order_id = p_order_id;
  return v_order || jsonb_build_object('order_items', coalesce(v_items, '[]'::jsonb));
end $$;

-- 4. Checkout trusted caller-supplied user ids, prices and payment results, and
--    read stock without locking it.
create or replace function public.create_order_secure(p_user_id uuid, p_items jsonb, p_billing jsonb,
  p_payment_method text default 'stripe', p_notes text default '', p_transaction jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_line record; v_sub numeric := 0; v_ship numeric; v_tax numeric;
  v_order_id bigint; v_order jsonb; v_items jsonb; v_requested int; v_found int := 0;
  v_simulated boolean := p_payment_method = 'stripe';
begin
  if v_uid is null then raise exception 'Please sign in to place an order.' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Cart is empty. Cannot create order.';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Too many different items in one order.'; end if;

  create temp table if not exists pg_temp.checkout_lines (product_id bigint primary key, qty int) on commit drop;
  truncate pg_temp.checkout_lines;
  insert into pg_temp.checkout_lines
  select coalesce(i->>'product_id', i->>'id')::bigint, sum(greatest(1, coalesce((i->>'qty')::int, 1)))
  from jsonb_array_elements(p_items) i
  where coalesce(i->>'product_id', i->>'id') ~ '^[0-9]{1,18}$' group by 1;
  select count(*) into v_requested from (select distinct coalesce(i->>'product_id', i->>'id') from jsonb_array_elements(p_items) i) d;

  -- Lock rows in a fixed order so concurrent checkouts queue instead of overselling or deadlocking.
  for v_line in
    select p.id, p.title, p.price, p.stock, p.stock_quantity, l.qty from public.products p
    join pg_temp.checkout_lines l on l.product_id = p.id where p.is_active order by p.id for update of p
  loop
    v_found := v_found + 1;
    if v_line.stock = 'out' or coalesce(v_line.stock_quantity, 0) < v_line.qty then
      raise exception 'Product "%" is out of stock or does not have sufficient quantity available.', v_line.title;
    end if;
    v_sub := v_sub + v_line.price * v_line.qty;
  end loop;
  if v_found <> v_requested then raise exception 'An item in your cart is no longer available. Please remove it and try again.'; end if;

  v_ship := round(v_sub * 0.01, 2); v_tax := round(v_sub * 0.02, 2);
  insert into public.orders (user_id, subtotal, shipping, tax, total, status, payment_method, payment_status, delivery_status, billing, notes)
  values (v_uid, v_sub, v_ship, v_tax, v_sub + v_ship + v_tax, case when v_simulated then 'processing' else 'pending' end,
    p_payment_method, case when v_simulated then 'simulated' else 'pending' end, 'processing',
    (coalesce(p_billing, '{}') - 'stripe_status') || jsonb_build_object('payment_status', case when v_simulated then 'simulated' else 'pending' end),
    left(coalesce(p_notes, ''), 1000))
  returning id into v_order_id;

  insert into public.order_items (order_id, product_id, title, price, qty, image)
  select v_order_id, p.id, p.title, p.price, l.qty, p.image from public.products p join pg_temp.checkout_lines l on l.product_id = p.id;
  update public.products p set stock_quantity = p.stock_quantity - l.qty,
    stock = case when p.stock_quantity - l.qty <= 0 then 'out' else 'in' end, updated_at = now()
  from pg_temp.checkout_lines l where l.product_id = p.id;

  select to_jsonb(o.*) into v_order from public.orders o where o.id = v_order_id;
  select jsonb_agg(to_jsonb(oi.*)) into v_items from public.order_items oi where oi.order_id = v_order_id;
  return jsonb_build_object('success', true, 'order_id', v_order_id, 'order', v_order, 'items', v_items);
end $$;

revoke execute on function public.create_order_secure(uuid, jsonb, jsonb, text, text, jsonb) from public, anon;
revoke execute on function public.update_order_status_admin(bigint, text, text) from public, anon;
revoke execute on function public.get_order_details(bigint) from public, anon;
grant execute on function public.create_order_secure(uuid, jsonb, jsonb, text, text, jsonb) to authenticated;
grant execute on function public.update_order_status_admin(bigint, text, text) to authenticated, service_role;
grant execute on function public.get_order_details(bigint) to authenticated, service_role;

-- 5. Orders could be inserted directly with any total, defaulting to 'paid'.
drop policy if exists orders_insert on public.orders;
drop policy if exists order_items_insert on public.order_items;
drop policy if exists orders_admin_update on public.orders;
revoke insert, update, delete on public.orders, public.order_items from anon, authenticated;
alter table public.orders alter column payment_status set default 'pending';

-- Final backstop: the database refuses negative stock whatever code runs.
alter table public.products add constraint products_stock_not_negative check (stock_quantity >= 0) not valid;
alter table public.products validate constraint products_stock_not_negative;

-- 6. Avatars: any signed-in user could replace or delete anyone's file.
drop policy if exists "avatars delete for authenticated" on storage.objects;
drop policy if exists avatars_delete_auth on storage.objects;
drop policy if exists "avatars insert for authenticated" on storage.objects;
drop policy if exists avatars_insert_auth on storage.objects;
drop policy if exists "avatars update for authenticated" on storage.objects;
drop policy if exists avatars_update_auth on storage.objects;
drop policy if exists avatars_select_public on storage.objects;  -- public bucket URLs do not need it; it allowed listing
create policy avatars_own_folder on storage.objects for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'avatars';

-- 7. Reviewer emails were public. They move, letter for letter, to a table that only the database owner can read.
create schema if not exists private;  -- never exposed through the API
revoke all on schema private from public, anon, authenticated;
create table private.review_emails (review_id bigint primary key references public.reviews(id) on delete cascade, user_email text not null, moved_at timestamptz not null default now());
revoke all on private.review_emails from public, anon, authenticated, service_role;
insert into private.review_emails (review_id, user_email) select id, user_email from public.reviews where user_email is not null;
create or replace function public.strip_review_email() returns trigger language plpgsql set search_path = '' as $$
begin new.user_email := null; return new; end $$;
drop trigger if exists strip_review_email on public.reviews;
create trigger strip_review_email before insert or update on public.reviews for each row execute function public.strip_review_email();
update public.reviews set user_email = null where user_email is not null;

-- 8. API roles never need these.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter function public.auto_confirm_user() set search_path = '';
do $$ declare f text; begin
  foreach f in array array['public.auto_confirm_user()','public.handle_new_user()','public.rls_auto_enable()','public.guard_profile_privileges()','public.strip_review_email()'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', f);
      if f like '%user()' then execute format('grant execute on function %s to supabase_auth_admin', f); end if;
    end if;
  end loop;
end $$;

-- Proof that nothing was lost. An exception here undoes everything above.
do $$ declare v_changed text; begin
  select string_agg(coalesce(b.name, a.name), ', ') into v_changed from lockdown_before b full join pg_temp.business_data() a using (name)
  where (b.row_count, b.fingerprint) is distinct from (a.row_count, a.fingerprint);
  if v_changed is not null then raise exception 'Stopped: data changed in %. Nothing was applied.', v_changed; end if;
  if exists (select id, user_email from lockdown_emails except select review_id, user_email from private.review_emails) then
    raise exception 'Stopped: a reviewer''s email was not kept. Nothing was applied.';
  end if;
end $$;
drop function pg_temp.business_data();
