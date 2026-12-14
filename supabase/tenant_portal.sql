-- Tenant app (applied to the live project as migration "tenant_portal", Dec 2026).
-- Each tenant record can carry a random secret `portal`. tenant.html#<secret> calls
-- pg_tenant_view (only that tenant's own room/rent/payments/deposit + PG name/UPI/rules,
-- never phone numbers, ID numbers or other tenants) and pg_tenant_complaint.
-- Complaints wait in pg_tenant_inbox until an allowed phone takes them with pg_inbox_take.
-- pg_change_code was also updated to move inbox rows to the new code.

create table if not exists public.pg_tenant_inbox (
  id bigint generated always as identity primary key,
  code text not null,
  tenant_id text not null,
  room_id text not null default '',
  tenant_name text not null default '',
  issue text not null,
  created_at timestamptz not null default now()
);
create index if not exists pg_tenant_inbox_code on public.pg_tenant_inbox(code);
alter table public.pg_tenant_inbox enable row level security;
revoke all on public.pg_tenant_inbox from anon, authenticated;
-- Function bodies: see the migration 'tenant_portal' in the Supabase project (list_migrations).
