-- Run ONLY after every phone has opened the new app version (Settings shows "Phones with access").
-- Until then, old app versions still use these code-only functions, which skip the access check.
revoke all on function public.pg_get(text), public.pg_put(text, jsonb, bigint) from public, anon, authenticated;
