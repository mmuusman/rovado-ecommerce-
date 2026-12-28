-- Minimal stand-in for the parts of a Supabase database that migrations rely on.
create schema auth; create schema storage; create schema extensions;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role, supabase_auth_admin;
create extension if not exists pgcrypto with schema extensions;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text,
  email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}', created_at timestamptz default now()
);
create type auth.factor_type as enum ('totp', 'webauthn', 'phone'); create type auth.factor_status as enum ('unverified', 'verified');
create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, friendly_name text, factor_type auth.factor_type not null,
  status auth.factor_status not null default 'unverified', secret text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, created_at timestamptz default now());
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant select on storage.buckets to anon, authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
-- `postgres` may use these schemas but owns nothing in them. The hosted project lets it manage storage policies through
-- the supautils extension, which is not available here; membership of the owning role has the same effect.
alter table storage.objects owner to supabase_storage_admin; alter table storage.buckets owner to supabase_storage_admin;
grant usage on schema auth, storage to postgres; grant usage, create on schema extensions to postgres; grant usage, create on schema storage to supabase_storage_admin;
grant all on all tables in schema auth, storage to postgres with grant option;
