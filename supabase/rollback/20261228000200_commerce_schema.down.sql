-- Keeps new tables and columns: dropping them would destroy orders, payments and audit records.
drop trigger if exists audit_row_change on public.products;
drop trigger if exists prepare_review on public.reviews;
alter table public.reviews alter column status set default 'approved';
update public.orders o set payment_status = b.payment_status from private.backup_20261228_orders b where b.id = o.id and o.payment_status = 'simulated';
-- Names the old site showed. A product edited since keeps the newer values.
update public.categories c set name = b.name from private.backup_20261228_categories b where b.id = c.id;
drop trigger if exists normalise_product on public.products;
update public.products p set title = b.title, slug = b.slug, category = b.category, stock = case when p.stock_quantity > 0 then b.stock else p.stock end
  from private.backup_20261228_products b where b.id = p.id and p.title = btrim(b.title);
-- Statuses the old site does not know are mapped to the closest one it does.
update public.orders set status = case status when 'payment_pending' then 'pending' when 'failed' then 'cancelled' when 'refunded' then 'cancelled' else 'processing' end
  where status in ('payment_pending','failed','refunded','refund_pending','partially_refunded');
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('pending','processing','paid','shipped','out_for_delivery','delivered','cancelled'));
update public.profiles set role = 'customer' where role not in ('customer','admin');
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('customer','admin'));
do $$ declare t text; begin
  foreach t in array array['orders','order_items','profiles','addresses','wishlist','contacts','return_requests','account_requests'] loop execute format('drop policy second_step on public.%I', t); end loop;
end $$;
drop policy products_public_read on public.products; drop policy products_staff_insert on public.products; drop policy products_staff_update on public.products;
create policy products_select_all on public.products for select using (true);
create policy products_admin_all on public.products for all using (public.is_admin()) with check (public.is_admin());
drop policy orders_select on public.orders; drop policy order_items_select on public.order_items;
create policy orders_select on public.orders for select using (auth.uid() = user_id or public.is_admin());
create policy order_items_select on public.order_items for select using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_admin())));
drop policy profiles_select on public.profiles; drop policy profiles_staff_update on public.profiles;
create policy profiles_select on public.profiles for select using (auth.uid() = id or public.is_admin());
create policy profiles_admin_all on public.profiles for all using (public.is_admin()) with check (public.is_admin());
drop policy contacts_staff_read on public.contacts; drop policy contacts_staff_update on public.contacts;
create policy "Admins can read contacts" on public.contacts for select to authenticated using (public.is_admin());
drop policy reviews_public_read on public.reviews;
create policy "Anyone can read reviews" on public.reviews for select using (true);
-- The two functions the old site shares with this version, exactly as they were.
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
