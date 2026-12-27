drop trigger if exists protect_role_change on public.profiles;
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.proname in
    ('get_storefront','search_catalog','suggest_products','get_product','get_public_offers','submit_support_request','request_account_deletion','export_my_data','track_event','my_access','protect_role_change')) loop
    execute 'drop function ' || f.sig;
  end loop;
end $$;
drop function if exists private.go_live_blockers();
drop function if exists private.product_card(public.products);
