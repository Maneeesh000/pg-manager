-- Shared storage for PG Manager phone-to-phone sync.
-- One row per access code. The table itself is not reachable from the app:
-- the app can only call pg_get / pg_put, which need the exact code, so data
-- can't be listed or read without it.
create table if not exists public.pg_docs (
  code text primary key check (char_length(code) between 12 and 64),
  data jsonb not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.pg_docs enable row level security;
revoke all on table public.pg_docs from anon, authenticated;

create or replace function public.pg_get(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('data', d.data, 'version', d.version)
  from public.pg_docs d where d.code = p_code;
$$;

-- Saves only if the stored version still equals p_version (0 = not created yet).
-- Otherwise returns the current copy so the app can merge and retry.
create or replace function public.pg_put(p_code text, p_data jsonb, p_version bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cur public.pg_docs;
begin
  if char_length(p_code) < 12 or char_length(p_code) > 64 then
    raise exception 'invalid code';
  end if;
  if octet_length(p_data::text) > 2000000 then
    raise exception 'data too large';
  end if;
  select * into cur from public.pg_docs where code = p_code for update;
  if not found then
    if p_version <> 0 then
      return jsonb_build_object('ok', false, 'data', null, 'version', 0);
    end if;
    insert into public.pg_docs(code, data, version) values (p_code, p_data, 1)
      on conflict (code) do nothing;
    if not found then
      select * into cur from public.pg_docs where code = p_code;
      return jsonb_build_object('ok', false, 'data', cur.data, 'version', cur.version);
    end if;
    return jsonb_build_object('ok', true, 'version', 1);
  end if;
  if cur.version <> p_version then
    return jsonb_build_object('ok', false, 'data', cur.data, 'version', cur.version);
  end if;
  update public.pg_docs set data = p_data, version = cur.version + 1, updated_at = now()
    where code = p_code;
  return jsonb_build_object('ok', true, 'version', cur.version + 1);
end;
$$;

revoke all on function public.pg_get(text) from public;
revoke all on function public.pg_put(text, jsonb, bigint) from public;
grant execute on function public.pg_get(text) to anon, authenticated;
grant execute on function public.pg_put(text, jsonb, bigint) to anon, authenticated;
