-- A harmless question the scheduled ping can ask without signing in: it returns the number 1
-- and reveals nothing. Paste into the Supabase SQL Editor and click Run. Safe to run more than once.
create or replace function public.keep_awake() returns int
language sql stable set search_path = '' as $$ select 1 $$;
grant execute on function public.keep_awake() to anon, authenticated;
