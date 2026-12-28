-- Removes the added indexes. The row rules stay as they are: they mean exactly the same as before, only faster.
drop index if exists public.addresses_user_idx, public.wishlist_product_idx, public.order_notes_order_idx,
  public.order_alerts_order_idx, public.payment_events_order_idx, public.shipping_methods_zone_idx;
