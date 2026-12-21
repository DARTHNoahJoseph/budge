-- Just enough of Supabase for the migrations to run on a plain Postgres: the roles, auth.users, auth.uid() (from the
-- request's JWT "sub", as Supabase does), auth.jwt() (the request's whole JWT, as Supabase's: an AI app's OAuth token
-- carries a client_id claim there) and pgcrypto in the extensions schema. Test-only; never applied to Supabase.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
-- As Supabase's: the legacy claim.sub setting first, else the sub in the claims (all a request sets today).
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Supabase's default: the API roles get every table in public; row-level security does the guarding.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
