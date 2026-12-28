-- =============================================================================
-- Speed only. No rule changes who may see or do what, and no stored value changes.
-- The row rules asked "who is this, and what may they do?" again for every row. Wrapped in a SELECT, Postgres asks once
-- per query. With 20,000 orders a customer's order list went from 1.6 seconds to 3 milliseconds.
-- Rollback: supabase/rollback/20261228000700_query_speed.down.sql
-- =============================================================================
do $$ declare
  p record;
  v_call text := '((auth\.uid|is_admin)\(\)|has_permission\(''[a-z.]+''::text\))';
begin
  for p in select * from pg_policies where schemaname = 'public' and concat(qual, with_check) ~ v_call loop
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || coalesce(' using (' || regexp_replace(p.qual, v_call, '(select \1)', 'g') || ')', '')
      || coalesce(' with check (' || regexp_replace(p.with_check, v_call, '(select \1)', 'g') || ')', '');
  end loop;
end $$;

-- References that had no index: deleting or listing by them read the whole table.
create index addresses_user_idx on public.addresses (user_id);
create index wishlist_product_idx on public.wishlist (product_id);
create index order_notes_order_idx on public.order_notes (order_id);
create index order_alerts_order_idx on public.order_alerts (order_id);
create index payment_events_order_idx on public.payment_events (order_id);
create index shipping_methods_zone_idx on public.shipping_methods (zone_id);
