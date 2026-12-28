-- =============================================================================
-- Commerce schema (expand step): only adds columns, tables and constraints that
-- existing rows satisfy, so the currently deployed site keeps working.
-- Rollback: supabase/rollback/20261228000200_commerce_schema.down.sql
-- =============================================================================
create extension if not exists pg_trgm with schema extensions;
create schema if not exists private;                      -- never exposed through the API
revoke all on schema private from public, anon, authenticated;

-- What this migration changes in existing rows is kept first, exactly as it was. Only the database owner can read it.
create table private.backup_20261228_categories as select id, name from public.categories;
create table private.backup_20261228_products as select id, title, slug, category, stock, is_active, updated_at from public.products;
create table private.backup_20261228_orders as select id, status, payment_status, delivery_status from public.orders;
revoke all on all tables in schema private from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- staff roles
do $$ declare c record; begin
  for c in select conname, conrelid::regclass::text t from pg_constraint
    where contype = 'c' and ((conrelid = 'public.profiles'::regclass and pg_get_constraintdef(oid) like '%role%')
      or (conrelid = 'public.orders'::regclass and pg_get_constraintdef(oid) like '%status%'))
  loop execute format('alter table %s drop constraint %I', c.t, c.conname); end loop;
end $$;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer','support_agent','fulfillment_operator','product_manager','store_manager','admin'));  -- 'admin' is the super admin

create table public.role_permissions (role text not null, permission text not null, primary key (role, permission));
insert into public.role_permissions (role, permission)
select 'admin', p from unnest(array['metrics.read','catalog.write','inventory.write','orders.read','orders.fulfil','orders.cancel','refunds.manage','customers.read','support.manage','reviews.moderate','promotions.manage','staff.manage','settings.manage','audit.read']) p
union all select 'store_manager', p from unnest(array['metrics.read','catalog.write','inventory.write','orders.read','orders.fulfil','orders.cancel','refunds.manage','customers.read','support.manage','reviews.moderate','promotions.manage','audit.read']) p
union all select 'product_manager', p from unnest(array['catalog.write','inventory.write','reviews.moderate']) p
union all select 'fulfillment_operator', p from unnest(array['orders.read','orders.fulfil','inventory.write']) p
union all select 'support_agent', p from unnest(array['orders.read','customers.read','support.manage','reviews.moderate']) p;

-- ------------------------------------------------------------- store settings
create table public.store_settings (
  id boolean primary key default true check (id),
  payment_mode text not null default 'demo' check (payment_mode in ('demo','live')),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  cod_enabled boolean not null default true, card_enabled boolean not null default false,
  guest_checkout_enabled boolean not null default true,
  reservation_minutes int not null default 30 check (reservation_minutes between 5 and 1440),
  return_window_days int check (return_window_days between 0 and 365),
  max_qty_per_line int not null default 10 check (max_qty_per_line between 1 and 100),
  legal_entity_name text, postal_address text, support_email text, support_phone text, support_hours text,
  tax_configuration_confirmed boolean not null default false, policies_confirmed boolean not null default false,
  payment_webhook_confirmed boolean not null default false, order_emails_confirmed boolean not null default false, catalog_confirmed boolean not null default false,
  require_staff_mfa boolean not null default false, updated_at timestamptz not null default now()
);
insert into public.store_settings default values;
create table private.secrets (name text primary key, value text not null);
insert into private.secrets values ('guest_token', encode(extensions.gen_random_bytes(32), 'hex'));

-- --------------------------------------------------------- shipping and taxes
create table public.country_rules (
  code text primary key check (code ~ '^[A-Z]{2}$'), postal_pattern text, postal_example text,
  postal_required boolean not null default true, region_required boolean not null default false, region_label text not null default 'State / province / region'
);
insert into public.country_rules values
  ('US','^[0-9]{5}(-[0-9]{4})?$','10001',true,true,'State'), ('CA','^[A-Za-z][0-9][A-Za-z] ?[0-9][A-Za-z][0-9]$','K1A 0B1',true,true,'Province'),
  ('GB','^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$','SW1A 1AA',true,false,'County'), ('PK','^[0-9]{5}$','44000',true,false,'Province'),
  ('IN','^[0-9]{6}$','110001',true,true,'State'), ('AU','^[0-9]{4}$','2000',true,true,'State'), ('DE','^[0-9]{5}$','10115',true,false,'State'),
  ('FR','^[0-9]{5}$','75001',true,false,'Region'), ('AE',null,null,false,true,'Emirate'), ('SA','^[0-9]{5}(-[0-9]{4})?$','11564',true,false,'Region');
create table public.shipping_zones (
  id bigserial primary key, name text not null, countries text[] not null check (cardinality(countries) > 0), is_active boolean not null default true
);
create table public.shipping_methods (
  id bigserial primary key, zone_id bigint not null references public.shipping_zones(id) on delete cascade,
  name text not null, price numeric(12,2) not null check (price >= 0), free_over numeric(12,2) check (free_over >= 0),
  min_days int check (min_days >= 0), max_days int, is_active boolean not null default true,
  is_verified boolean not null default false,  -- only verified methods are offered in live mode
  check (max_days is null or min_days is null or max_days >= min_days)
);
-- Demo rates mirror what the site already advertised: $15, free over $199. No delivery estimate is claimed.
with z as (insert into public.shipping_zones (name, countries) values ('Demo zone', array['US','PK']) returning id)
insert into public.shipping_methods (zone_id, name, price, free_over) select id, 'Standard shipping', 15, 199 from z;
create table public.tax_rules (
  id bigserial primary key, country text not null check (country ~ '^[A-Z]{2}$'), region text, name text not null,
  rate_bps int not null check (rate_bps between 0 and 5000), applies_to_shipping boolean not null default false,
  is_active boolean not null default true, is_verified boolean not null default false
);

-- -------------------------------------------------------------------- catalog
alter table public.categories add column if not exists sort_order int not null default 0,
  add column if not exists legacy_key text unique, add column if not exists keywords text not null default '';
update public.categories set name = 'Smartphones', legacy_key = 'cellphones-tablets', sort_order = 1, keywords = 'phone phones mobile cellphone cellphones smartphone' where slug = 'cellphones';
update public.categories set name = 'Laptops', legacy_key = 'laptops-computers', sort_order = 2, keywords = 'laptop notebook computer computers pc' where slug = 'laptops';

alter table public.products
  add column if not exists category_id int references public.categories(id),
  add column if not exists status text not null default 'published' check (status in ('draft','published','archived')),
  -- old_price is shown to shoppers only after staff confirm it was genuinely charged.
  add column if not exists compare_at_verified boolean not null default false,
  add column if not exists search_text text generated always as (lower(coalesce(title,'') || ' ' || coalesce(brand,'') || ' ' || coalesce(sku,'') || ' '
    || coalesce(short_description,'') || ' ' || coalesce(processor,'') || ' ' || coalesce(ram,'') || ' ' || coalesce(storage,'') || ' ' || coalesce(gpu,'') || ' ' || coalesce(operating_system,''))) stored;

create or replace function public.normalise_product() returns trigger language plpgsql set search_path = '' as $$
begin
  new.title := btrim(new.title);
  if nullif(btrim(coalesce(new.slug, '')), '') is null then
    new.slug := btrim(regexp_replace(lower(new.title), '[^a-z0-9]+', '-', 'g'), '-') || case when tg_op = 'INSERT' then '-' || new.id else '' end;
  end if;
  if tg_op = 'INSERT' then
    if new.category_id is null then select id into new.category_id from public.categories where legacy_key = new.category or slug = new.category; end if;
    if new.status = 'published' and new.is_active is false then new.status := 'draft'; end if;
  else
    if new.category_id is not distinct from old.category_id and new.category is distinct from old.category then
      select id into new.category_id from public.categories where legacy_key = new.category or slug = new.category;
    end if;
    if new.status is not distinct from old.status and new.is_active is distinct from old.is_active then
      new.status := case when new.is_active then 'published' else 'archived' end;
    end if;
  end if;
  if new.category_id is not null then select coalesce(legacy_key, slug) into new.category from public.categories where id = new.category_id; end if;
  new.is_active := new.status = 'published';
  if new.stock is distinct from 'contact' then new.stock := case when coalesce(new.stock_quantity, 0) > 0 then 'in' else 'out' end; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger normalise_product before insert or update on public.products for each row execute function public.normalise_product();
update public.products p set category_id = (select id from public.categories c where c.legacy_key = p.category or c.slug = p.category), slug = nullif(slug, '');
create unique index products_slug_key on public.products (slug);
create unique index products_sku_key on public.products (sku) where sku is not null and sku <> '';
create index products_category_id_idx on public.products (category_id) where is_active;
create index products_search_idx on public.products using gin (search_text extensions.gin_trgm_ops);
alter table public.products add constraint products_price_not_negative check (price >= 0) not valid;
alter table public.products validate constraint products_price_not_negative;

create table public.inventory_movements (
  id bigserial primary key, product_id bigint not null references public.products(id) on delete restrict,
  delta int not null, quantity_after int not null, reason text not null, order_id bigint, actor_id uuid, note text, created_at timestamptz not null default now()
);
create index inventory_movements_product_idx on public.inventory_movements (product_id, created_at desc);
-- A trigger rather than application code, so no path can change stock without leaving a record.
create or replace function public.log_stock_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_old int := case when tg_op = 'UPDATE' then coalesce(old.stock_quantity, 0) else 0 end;
begin
  if coalesce(new.stock_quantity, 0) <> v_old then
    insert into public.inventory_movements (product_id, delta, quantity_after, reason, order_id, actor_id, note)
    values (new.id, coalesce(new.stock_quantity, 0) - v_old, coalesce(new.stock_quantity, 0),
      coalesce(nullif(current_setting('app.stock_reason', true), ''), case when tg_op = 'INSERT' then 'initial_stock' else 'manual_edit' end),
      nullif(current_setting('app.stock_order', true), '')::bigint, auth.uid(), nullif(current_setting('app.stock_note', true), ''));
  end if;
  return null;
end $$;
create trigger log_stock_change after insert or update of stock_quantity on public.products for each row execute function public.log_stock_change();
insert into public.inventory_movements (product_id, delta, quantity_after, reason) select id, coalesce(stock_quantity, 0), coalesce(stock_quantity, 0), 'opening_balance' from public.products;

-- --------------------------------------------------------------------- orders
alter table public.orders add constraint orders_status_check check (status in ('pending','payment_pending','paid','processing','shipped','out_for_delivery','delivered',
  'cancelled','refund_pending','partially_refunded','refunded','failed'));
alter table public.orders
  add column if not exists public_ref text, add column if not exists email text, add column if not exists currency text not null default 'USD',
  add column if not exists discount numeric(12,2) not null default 0, add column if not exists coupon_code text, add column if not exists shipping_method text,
  add column if not exists shipping_address jsonb, add column if not exists is_demo boolean not null default false,
  add column if not exists idempotency_key uuid, add column if not exists request_hash text,
  add column if not exists reserved_until timestamptz, add column if not exists stock_restored_at timestamptz,
  add column if not exists paid_at timestamptz, add column if not exists carrier text, add column if not exists tracking_number text;

-- Ambiguous characters are left out because customers read these aloud to support.
create or replace function private.new_order_ref() returns text language sql volatile set search_path = '' as $$
  select 'RV-' || string_agg(substr('23456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + (get_byte(b, i) % 30), 1), '' order by i)
  from (select extensions.gen_random_bytes(9) b) s, generate_series(0, 8) i;
$$;
create or replace function public.default_order_fields() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.public_ref := coalesce(new.public_ref, private.new_order_ref());
  new.email := lower(btrim(coalesce(new.email, new.billing->>'email')));
  if new.payment_status = 'simulated' then new.is_demo := true; end if;
  return new;
end $$;
create trigger default_order_fields before insert on public.orders for each row execute function public.default_order_fields();
update public.orders set public_ref = private.new_order_ref() where public_ref is null;
update public.orders set email = lower(btrim(billing->>'email')) where email is null;
-- No payment gateway was ever connected, so past card "payments" are relabelled truthfully. Originals are in the backup table above.
update public.orders set is_demo = true, payment_status = 'simulated' where payment_method = 'stripe';
alter table public.orders alter column public_ref set not null;
create unique index orders_public_ref_key on public.orders (public_ref);
create unique index orders_idempotency_key on public.orders (idempotency_key);
create index orders_created_idx on public.orders (created_at desc);
create index orders_reserved_idx on public.orders (reserved_until) where status = 'payment_pending';
alter table public.orders add constraint orders_amounts_check check (subtotal >= 0 and shipping >= 0 and tax >= 0 and discount >= 0 and total >= 0) not valid;

alter table public.order_items add column if not exists sku text, add column if not exists slug text;
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_product_idx on public.order_items (product_id);
alter table public.order_items add constraint order_items_product_fk foreign key (product_id) references public.products(id) on delete restrict not valid;

create table public.order_status_history (
  id bigserial primary key, order_id bigint not null references public.orders(id) on delete cascade, from_status text, to_status text not null,
  note text, actor_type text not null check (actor_type in ('customer','staff','system','payment_provider')), actor_id uuid, created_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history (order_id, created_at);
insert into public.order_status_history (order_id, to_status, actor_type, note, created_at) select id, status, 'system', 'Status when order history was introduced', now() from public.orders;
create table public.order_notes (
  id bigserial primary key, order_id bigint not null references public.orders(id) on delete cascade, body text not null check (length(body) between 1 and 2000),
  author_id uuid, created_at timestamptz not null default now()
);
create table private.order_transitions (from_status text, to_status text, primary key (from_status, to_status));
insert into private.order_transitions values
  ('pending','processing'),('pending','paid'),('pending','cancelled'),
  ('payment_pending','paid'),('payment_pending','failed'),('payment_pending','cancelled'),
  ('paid','processing'),('paid','refund_pending'),('paid','refunded'),('paid','partially_refunded'),
  ('processing','shipped'),('processing','cancelled'),('processing','refund_pending'),('processing','refunded'),('processing','partially_refunded'),
  ('shipped','out_for_delivery'),('shipped','delivered'),('shipped','refund_pending'),('shipped','refunded'),('shipped','partially_refunded'),
  ('out_for_delivery','delivered'),('out_for_delivery','shipped'),('delivered','refund_pending'),('delivered','refunded'),('delivered','partially_refunded'),
  ('refund_pending','refunded'),('refund_pending','partially_refunded'),('refund_pending','processing'),('refund_pending','delivered'),
  ('partially_refunded','refund_pending'),('partially_refunded','refunded'),('partially_refunded','shipped'),('partially_refunded','processing'),('partially_refunded','delivered'),
  ('cancelled','refunded');

-- ------------------------------------------------------------------- payments
create table public.payments (
  id bigserial primary key, order_id bigint not null references public.orders(id) on delete restrict, provider text not null, provider_ref text not null,
  amount numeric(12,2) not null check (amount >= 0), currency text not null, status text not null check (status in ('pending','succeeded','failed','disputed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (provider, provider_ref)
);
create index payments_order_idx on public.payments (order_id);
create table public.payment_events (
  id bigserial primary key, provider text not null, event_id text not null, kind text not null, order_id bigint references public.orders(id), payment_ref text,
  amount numeric(12,2), currency text, occurred_at timestamptz, outcome text not null default 'received', received_at timestamptz not null default now(), unique (provider, event_id)
);
create table public.refunds (
  id uuid primary key default gen_random_uuid(), order_id bigint not null references public.orders(id) on delete restrict, amount numeric(12,2) not null check (amount > 0),
  reason text not null, status text not null default 'requested' check (status in ('requested','succeeded','failed')), provider text not null, provider_ref text,
  idempotency_key uuid not null unique, requested_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (provider, provider_ref)
);
create index refunds_order_idx on public.refunds (order_id);
-- Holds no address: that is read from the order when the message is sent, so nothing outlives the order.
create table private.order_emails (
  id bigserial primary key, order_id bigint not null references public.orders(id) on delete cascade, kind text not null, event_key text not null default '', detail jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','sending','accepted','failed','expired')), attempts int not null default 0, next_attempt_at timestamptz not null default now(),
  provider_ref text, last_error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (order_id, kind, event_key)
);
create index order_emails_due_idx on private.order_emails (next_attempt_at) where status in ('queued','sending');
revoke all on private.order_emails from public, anon, authenticated, service_role;
create table public.order_alerts (
  id bigserial primary key, order_id bigint references public.orders(id) on delete cascade, kind text not null, detail text not null, created_at timestamptz not null default now(), resolved_at timestamptz
);

-- ---------------------------------------------------------------- promotions
create table public.promotions (
  id bigserial primary key, code text not null check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,32}$'), name text not null, kind text not null check (kind in ('percent','fixed')),
  value numeric(12,2) not null check (value > 0), min_subtotal numeric(12,2) not null default 0 check (min_subtotal >= 0), starts_at timestamptz not null default now(), ends_at timestamptz,
  usage_limit int check (usage_limit > 0), per_customer_limit int default 1 check (per_customer_limit > 0), product_ids bigint[], is_public boolean not null default false,
  is_active boolean not null default true, created_at timestamptz not null default now(), check (kind <> 'percent' or value <= 100), check (ends_at is null or ends_at > starts_at)
);
create unique index promotions_code_key on public.promotions (code);
create table public.coupon_redemptions (
  order_id bigint primary key references public.orders(id) on delete cascade, promotion_id bigint not null references public.promotions(id) on delete restrict,
  user_id uuid, email text not null, amount numeric(12,2) not null, created_at timestamptz not null default now()
);
create index coupon_redemptions_promo_idx on public.coupon_redemptions (promotion_id);

-- --------------------------------------------- reviews, returns, support, etc.
alter table public.reviews add column if not exists status text not null default 'pending' check (status in ('pending','approved','rejected')),
  add column if not exists verified_purchase boolean not null default false;
update public.reviews set status = 'approved';   -- already public before moderation existed
-- Fails (and rolls the migration back) if duplicates exist; resolve those by hand rather than discarding reviews.
create unique index reviews_one_per_customer on public.reviews (product_id, user_id);
create or replace function public.prepare_review() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if public.is_end_user_request() and not public.has_permission('reviews.moderate') then
    new.status := 'pending';
    select nullif(split_part(btrim(full_name), ' ', 1), '') into v_name from public.profiles where id = new.user_id;
    new.user_name := coalesce(v_name, 'Customer');
    new.title := left(btrim(new.title), 120); new.comment := left(btrim(new.comment), 2000);
    if length(new.comment) < 10 then raise exception 'Please write at least 10 characters.' using hint = 'REVIEW_TOO_SHORT'; end if;
  end if;
  new.verified_purchase := exists (select 1 from public.orders o join public.order_items i on i.order_id = o.id
    where o.user_id = new.user_id and i.product_id = new.product_id and o.status in ('delivered','partially_refunded') and not o.is_demo);
  new.updated_at := now();
  return new;
end $$;

create table public.return_requests (
  id bigserial primary key, order_id bigint not null references public.orders(id) on delete cascade, user_id uuid,
  reason text not null check (reason in ('damaged','wrong_item','not_as_described','changed_mind','other')), details text check (length(details) <= 2000),
  status text not null default 'requested' check (status in ('requested','approved','rejected','received','closed')), resolution_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index return_requests_one_open on public.return_requests (order_id) where status in ('requested','approved','received');

alter table public.contacts add column if not exists reference text, add column if not exists topic text, add column if not exists order_ref text,
  add column if not exists user_id uuid, add column if not exists status text not null default 'open' check (status in ('open','in_progress','resolved')),
  add column if not exists staff_note text, add column if not exists updated_at timestamptz default now();
alter table public.contacts add constraint contacts_length_check check (length(message) <= 5000 and length(email) <= 254 and length(first_name) <= 100 and length(last_name) <= 100 and length(coalesce(subject,'')) <= 200) not valid;

create table public.account_requests (
  id bigserial primary key, user_id uuid not null references auth.users(id) on delete cascade, kind text not null default 'deletion' check (kind = 'deletion'),
  status text not null default 'open' check (status in ('open','completed','declined')), note text, created_at timestamptz not null default now()
);
create unique index account_requests_one_open on public.account_requests (user_id, kind) where status = 'open';

create table public.admin_audit_logs (
  id bigserial primary key, actor_id uuid, actor_role text, action text not null, entity_type text not null, entity_id text, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create index admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);

create table public.storefront_events (
  id bigserial primary key, name text not null check (name in ('product_view','add_to_cart','checkout_start','purchase','checkout_failure')),
  dedupe_key uuid not null unique, visitor uuid not null, product_id bigint, created_at timestamptz not null default now()
);
create index storefront_events_created_idx on public.storefront_events (created_at desc);
create table private.rate_limits (bucket text, client text, window_start timestamptz, hits int not null default 1, primary key (bucket, client, window_start));

-- ------------------------------------------------------- row level security
-- Whoever turned on two-step verification must have entered the code. Asking for it only on the sign-in page would
-- leave a stolen password enough for anyone who calls the API directly.
create or replace function public.second_step_done() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2' or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified');
$$;
revoke all on function public.second_step_done() from public, anon;
grant execute on function public.second_step_done() to authenticated, service_role;
create or replace function public.has_permission(p_permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join public.role_permissions r on r.role = p.role where p.id = auth.uid() and r.permission = p_permission)
    and (coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2' or not (select require_staff_mfa from public.store_settings)) and public.second_step_done();
$$;
-- The functions kept for the old site ask is_admin(), so it must hold administrators to the same rules.
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_permission('staff.manage');
$$;
create or replace function public.get_order_details(p_order_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order jsonb; v_items jsonb;
begin
  select to_jsonb(o.*) into v_order from public.orders o
  where o.id = p_order_id and ((o.user_id = auth.uid() and public.second_step_done()) or public.is_admin() or not public.is_end_user_request());
  if v_order is null then return null; end if;
  select jsonb_agg(to_jsonb(oi.*)) into v_items from public.order_items oi where oi.order_id = p_order_id;
  return v_order || jsonb_build_object('order_items', coalesce(v_items, '[]'::jsonb));
end $$;
create trigger prepare_review before insert or update on public.reviews for each row execute function public.prepare_review();

do $$ declare t text; begin
  foreach t in array array['role_permissions','store_settings','country_rules','shipping_zones','shipping_methods','tax_rules','inventory_movements','order_status_history','order_notes','payments',
    'payment_events','refunds','order_alerts','promotions','coupon_redemptions','return_requests','account_requests','admin_audit_logs','storefront_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- The hosted project gives service_role no access to the original tables. The payment server needs the order reference for a refund, nothing else.
grant select (id, public_ref) on public.orders to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
revoke usage on all sequences in schema public from anon;
grant usage on sequence public.contacts_id_seq to anon;

create policy staff_read on public.role_permissions for select to authenticated using (public.has_permission('staff.manage'));
create policy staff_read on public.store_settings for select to authenticated using (public.has_permission('settings.manage'));
create policy staff_read on public.inventory_movements for select to authenticated using (public.has_permission('inventory.write'));
create policy staff_read on public.order_notes for select to authenticated using (public.has_permission('orders.read'));
create policy staff_read on public.payments for select to authenticated using (public.has_permission('orders.read'));
create policy staff_read on public.payment_events for select to authenticated using (public.has_permission('orders.read'));
create policy staff_read on public.order_alerts for select to authenticated using (public.has_permission('orders.read'));
create policy staff_read on public.coupon_redemptions for select to authenticated using (public.has_permission('promotions.manage'));
create policy staff_read on public.admin_audit_logs for select to authenticated using (public.has_permission('audit.read'));
create policy staff_read on public.storefront_events for select to authenticated using (public.has_permission('metrics.read'));
create policy staff_read on public.account_requests for select to authenticated using (user_id = auth.uid() or public.has_permission('customers.read'));
create policy owner_or_staff_read on public.order_status_history for select to authenticated using (public.has_permission('orders.read') or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy owner_or_staff_read on public.refunds for select to authenticated using (public.has_permission('orders.read') or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy owner_or_staff_read on public.return_requests for select to authenticated using (user_id = auth.uid() or public.has_permission('orders.read'));
-- Settings-style tables: staff edit rows directly; every change is captured by the audit trigger.
do $$ declare r record; begin
  for r in select * from (values ('shipping_zones','settings.manage'),('shipping_methods','settings.manage'),('tax_rules','settings.manage'),('country_rules','settings.manage'),('promotions','promotions.manage')) v(t, perm) loop
    execute format('create policy staff_manage on public.%I for all to authenticated using (public.has_permission(%L)) with check (public.has_permission(%L))', r.t, r.perm, r.perm);
    execute format('grant insert, update on public.%I to authenticated', r.t);
  end loop;
end $$;

drop policy products_admin_all on public.products; drop policy products_select_all on public.products;
create policy products_public_read on public.products for select using (is_active or public.has_permission('catalog.write'));
create policy products_staff_insert on public.products for insert to authenticated with check (public.has_permission('catalog.write'));
create policy products_staff_update on public.products for update to authenticated using (public.has_permission('catalog.write')) with check (public.has_permission('catalog.write'));
revoke delete on public.products from authenticated;       -- products are archived; past orders refer to them
create policy categories_staff_all on public.categories for all to authenticated using (public.has_permission('catalog.write')) with check (public.has_permission('catalog.write'));
revoke delete on public.categories from authenticated;
drop policy orders_select on public.orders; drop policy order_items_select on public.order_items;
create policy orders_select on public.orders for select to authenticated using (user_id = auth.uid() or public.has_permission('orders.read'));
create policy order_items_select on public.order_items for select to authenticated using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.has_permission('orders.read'))));
revoke select on public.orders, public.order_items from anon;
drop policy profiles_admin_all on public.profiles; drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or public.has_permission('customers.read'));
create policy profiles_staff_update on public.profiles for update to authenticated using (public.has_permission('staff.manage')) with check (public.has_permission('staff.manage'));
revoke select on public.profiles, public.addresses, public.wishlist, public.contacts from anon;
drop policy "Admins can read contacts" on public.contacts;
create policy contacts_staff_read on public.contacts for select to authenticated using (user_id = auth.uid() or public.has_permission('support.manage'));
create policy contacts_staff_update on public.contacts for update to authenticated using (public.has_permission('support.manage')) with check (public.has_permission('support.manage'));
drop policy "Anyone can read reviews" on public.reviews;
create policy reviews_public_read on public.reviews for select using (status = 'approved' or user_id = auth.uid() or public.has_permission('reviews.moderate'));

do $$ declare t text; begin
  foreach t in array array['orders','order_items','profiles','addresses','wishlist','contacts','return_requests','account_requests'] loop
    execute format('create policy second_step on public.%I as restrictive for all to authenticated using ((select public.second_step_done()))', t);
  end loop;
end $$;

-- Audit trail for direct edits by staff.
create or replace function public.audit_row_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_new jsonb := to_jsonb(new); v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end; v_diff jsonb;
begin
  if auth.uid() is null then return null; end if;
  select jsonb_object_agg(n.key, jsonb_build_object('from', v_old->n.key, 'to', n.value)) into v_diff
  from jsonb_each(v_new) n where n.value is distinct from v_old->n.key and n.key not in ('updated_at','search_text');
  if v_diff is null or coalesce(current_setting('app.stock_reason', true), '') in ('order_placed','order_released') then return null; end if;
  insert into public.admin_audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
  values (auth.uid(), (select role from public.profiles where id = auth.uid()), tg_table_name || '.' || lower(tg_op), tg_table_name, v_new->>'id', v_diff);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['products','categories','promotions','shipping_zones','shipping_methods','tax_rules'] loop
    execute format('create trigger audit_row_change after insert or update on public.%I for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
