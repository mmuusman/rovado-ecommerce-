do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('quote_cart','place_order','get_order','track_order','cancel_order','request_return','record_payment_event','release_expired_reservations','get_payable_order') loop
    execute 'drop function ' || f.sig;
  end loop;
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in
    ('price_cart','restore_stock','transition_order','order_json','authorise_order','settle_refunds','guest_token','rate_limit','require_permission','require_recent_auth','audit','fail') loop
    execute 'drop function ' || f.sig;
  end loop;
end $$;
