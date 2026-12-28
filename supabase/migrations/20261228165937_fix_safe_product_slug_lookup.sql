-- Fix catalog product details for non-numeric slugs.
-- Applied to live and staging on 2026-12-28; no existing row data changed.
-- The original migration is unchanged for auditability.
create or replace function public.get_product(p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select private.product_card(p) || jsonb_build_object('sku', p.sku, 'description', p.description, 'images', (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements_text(coalesce(p.images, '[]') || coalesce(p.additional_images, '[]')) x where x <> coalesce(p.image, '')),
    'max_qty', least(coalesce(p.stock_quantity, 0), (select max_qty_per_line from public.store_settings)), 'updated_at', p.updated_at,
    'specs', (select coalesce(jsonb_agg(jsonb_build_object('label', l, 'value', v) order by n), '[]') from (values (1,'Processor',p.processor),(2,'Memory',p.ram),(3,'Storage',p.storage),(4,'Display',p.display),(5,'Graphics',p.gpu),(6,'Camera',p.camera),(7,'Operating system',p.operating_system)) s(n, l, v) where nullif(btrim(v), '') is not null),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.user_name, 'rating', r.rating, 'title', r.title, 'comment', r.comment, 'verified', r.verified_purchase, 'at', r.created_at) order by r.created_at desc), '[]') from (select * from public.reviews where product_id = p.id and status = 'approved' order by created_at desc limit 50) r),
    'related', (select coalesce(jsonb_agg(private.product_card(o)), '[]') from (select * from public.products x where x.category_id = p.category_id and x.id <> p.id and x.is_active order by (coalesce(x.stock_quantity, 0) > 0) desc, abs(x.price - p.price) limit 6) o))
  from public.products p where p.is_active and (p.slug = p_key or p.id = (case when p_key ~ '^[0-9]{1,15}$' then p_key::bigint else null end)) order by (p.slug = p_key) desc limit 1;
$$;
