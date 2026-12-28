-- =============================================================================
-- Product photos hosted by the store itself, instead of addresses on other companies' websites.
-- Anyone can see a photo by its address. Only staff who manage the catalogue can add, replace, remove or list them.
-- Rollback: supabase/rollback/20261228000600_product_photos.down.sql
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 2097152, array['image/jpeg','image/webp']) on conflict (id) do nothing;
create policy product_photos_staff on storage.objects for all to authenticated
  using (bucket_id = 'product-photos' and public.has_permission('catalog.write'))
  with check (bucket_id = 'product-photos' and public.has_permission('catalog.write'));
