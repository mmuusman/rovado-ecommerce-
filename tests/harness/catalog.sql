-- Describes everything in a database that decides who can do what: columns, constraints, functions, policies, grants.
-- Reads the catalogue only, never customer rows. Run on the hosted project to refresh live-catalog.json (see docs/13).
select jsonb_build_object(
 'columns', (select jsonb_object_agg(table_name, cols) from (select table_name, md5(string_agg(concat_ws('|',column_name,data_type,is_nullable,column_default), E'\n' order by column_name)) cols from information_schema.columns where table_schema='public' group by 1) x),
 'constraints', (select jsonb_agg(conrelid::regclass::text||' '||pg_get_constraintdef(oid) order by conrelid::regclass::text collate "C", pg_get_constraintdef(oid) collate "C") from pg_constraint where connamespace='public'::regnamespace),
 'indexes', (select jsonb_agg(indexdef order by indexdef collate "C") from pg_indexes where schemaname='public'),
 'functions', (select jsonb_object_agg(p.oid::regprocedure::text, md5(replace(pg_get_functiondef(p.oid), E'\r', ''))) from pg_proc p where p.pronamespace='public'::regnamespace),
 'function_execute', (select jsonb_object_agg(p.oid::regprocedure::text, (select jsonb_agg(r order by r) from unnest(array['anon','authenticated','service_role','supabase_auth_admin']) r where has_function_privilege(r, p.oid, 'execute'))) from pg_proc p where p.pronamespace='public'::regnamespace),
 'policies', (select jsonb_agg(concat_ws(' | ', schemaname||'.'||tablename, policyname, cmd, roles::text, regexp_replace(qual,'\s+',' ','g'), regexp_replace(with_check,'\s+',' ','g')) order by schemaname, tablename, policyname collate "C") from pg_policies where schemaname='public' or (schemaname='storage' and tablename='objects')),
 'table_grants', (select jsonb_object_agg(c.relname, g) from pg_class c, lateral (select jsonb_object_agg(r, p) g from (select a.grantee::regrole::text r, string_agg(a.privilege_type, ',' order by a.privilege_type) p from aclexplode(c.relacl) a where a.grantee::regrole::text <> 'postgres' group by 1) y) z where c.relnamespace='public'::regnamespace and c.relkind in ('r','S')),
 'default_grants', (select jsonb_agg(jsonb_build_array(d.defaclobjtype, a.grantee::regrole::text, a.privilege_type) order by d.defaclobjtype, a.grantee::regrole::text, a.privilege_type) from pg_default_acl d, aclexplode(d.defaclacl) a where d.defaclnamespace='public'::regnamespace and d.defaclrole='postgres'::regrole and a.grantee <> d.defaclrole),
 'rls', (select jsonb_object_agg(relname, relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relkind='r'),
 'triggers', (select jsonb_agg(pg_get_triggerdef(oid) order by tgname) from pg_trigger where not tgisinternal and (tgrelid='auth.users'::regclass or tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace))),
 'event_triggers', (select jsonb_agg(evtname||' '||evtevent||' '||evtfoid::regproc::text order by evtname) from pg_event_trigger where evtfoid::regproc::text like '%rls_auto_enable'),
 'avatars_bucket', (select jsonb_build_object('public',public,'file_size_limit',file_size_limit,'allowed_mime_types',allowed_mime_types) from storage.buckets where id='avatars')
) as catalog;
