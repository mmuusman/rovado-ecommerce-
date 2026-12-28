-- Restores access the old site had where it is safe to. The vulnerable function
-- bodies, direct order inserts and the self-promotion hole are NOT restored.
grant delete on public.profiles to authenticated;
grant update on public.orders to authenticated;
create policy orders_admin_update on public.orders for update using (public.is_admin());
update storage.buckets set allowed_mime_types = null where id = 'avatars';  -- the 5 MB limit was there before
