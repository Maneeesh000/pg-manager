-- Phone access control (applied to the live project as migration "phone_access", Dec 2026).
-- Every phone has a random device id. The first phone that opens a code becomes its admin.
-- The admin can remove a phone (it gets 'revoked' and wipes its shared data) or change the code
-- (phones still allowed get 'moved:<new code>' and follow automatically).

create table if not exists public.pg_devices (
  code text not null,
  device_id text not null,
  name text not null default '',
  is_admin boolean not null default false,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (code, device_id)
);
create table if not exists public.pg_code_moves (
  old_code text primary key,
  new_code text not null,
  moved_at timestamptz not null default now()
);
alter table public.pg_devices enable row level security;
alter table public.pg_code_moves enable row level security;
revoke all on public.pg_devices, public.pg_code_moves from anon, authenticated;

-- Functions (definitions as stored in the database)
create or replace function public._pg_check(p_code text, p_device text, p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare d public.pg_devices; mv text; has_any boolean;
begin
  if p_device is null or char_length(p_device) < 8 or char_length(p_device) > 64 then
    raise exception 'invalid device';
  end if;
  select new_code into mv from public.pg_code_moves where old_code = p_code;
  if mv is not null then
    select * into d from public.pg_devices where code = mv and device_id = p_device;
    if found and not d.revoked then return 'moved:' || mv; end if;
    return 'revoked';
  end if;
  select * into d from public.pg_devices where code = p_code and device_id = p_device;
  if found then
    if d.revoked then return 'revoked'; end if;
    update public.pg_devices set last_seen = now(), name = coalesce(nullif(p_name,''), name)
      where code = p_code and device_id = p_device;
    return 'ok';
  end if;
  select exists(select 1 from public.pg_devices where code = p_code) into has_any;
  insert into public.pg_devices(code, device_id, name, is_admin)
    values (p_code, p_device, coalesce(p_name,''), not has_any);
  return 'ok';
end; $$;

create or replace function public._pg_is_admin(p_code text, p_device text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin and not revoked from public.pg_devices where code = p_code and device_id = p_device), false);
$$;

create or replace function public.pg_get2(p_code text, p_device text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st text; r jsonb;
begin
  if char_length(p_code) < 12 or char_length(p_code) > 64 then raise exception 'invalid code'; end if;
  st := public._pg_check(p_code, p_device, p_name);
  if st <> 'ok' then return jsonb_build_object('status', st); end if;
  select jsonb_build_object('status','ok','data', d.data, 'version', d.version, 'admin', public._pg_is_admin(p_code, p_device))
    into r from public.pg_docs d where d.code = p_code;
  return coalesce(r, jsonb_build_object('status','ok','data',null,'version',0,'admin', public._pg_is_admin(p_code, p_device)));
end; $$;

create or replace function public.pg_put2(p_code text, p_device text, p_data jsonb, p_version bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st text; r jsonb;
begin
  st := public._pg_check(p_code, p_device, '');
  if st <> 'ok' then return jsonb_build_object('ok', false, 'status', st); end if;
  r := public.pg_put(p_code, p_data, p_version);
  return r || jsonb_build_object('status','ok');
end; $$;

create or replace function public.pg_devices_list(p_code text, p_device text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st text;
begin
  st := public._pg_check(p_code, p_device, '');
  if st <> 'ok' then return jsonb_build_object('status', st); end if;
  return jsonb_build_object('status','ok','admin', public._pg_is_admin(p_code, p_device), 'devices',
    coalesce((select jsonb_agg(jsonb_build_object('id', device_id, 'name', name, 'admin', is_admin,
      'last_seen', last_seen, 'me', device_id = p_device) order by created_at)
      from public.pg_devices where code = p_code and not revoked), '[]'::jsonb));
end; $$;

create or replace function public.pg_device_action(p_code text, p_device text, p_target text, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if public._pg_check(p_code, p_device, '') <> 'ok' or not public._pg_is_admin(p_code, p_device) then
    return jsonb_build_object('ok', false, 'error', 'Only the admin phone can do this.');
  end if;
  if p_target = p_device then return jsonb_build_object('ok', false, 'error', 'You can''t do that to this phone.'); end if;
  if p_action = 'remove' then
    update public.pg_devices set revoked = true, is_admin = false where code = p_code and device_id = p_target;
  elsif p_action = 'make_admin' then
    update public.pg_devices set is_admin = true where code = p_code and device_id = p_target and not revoked;
    update public.pg_devices set is_admin = false where code = p_code and device_id = p_device;
  else
    return jsonb_build_object('ok', false, 'error', 'unknown action');
  end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.pg_change_code(p_code text, p_device text, p_new text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if public._pg_check(p_code, p_device, '') <> 'ok' or not public._pg_is_admin(p_code, p_device) then
    return jsonb_build_object('ok', false, 'error', 'Only the admin phone can do this.');
  end if;
  if char_length(p_new) < 12 or char_length(p_new) > 64 or exists(select 1 from public.pg_docs where code = p_new) then
    return jsonb_build_object('ok', false, 'error', 'bad new code');
  end if;
  update public.pg_docs set code = p_new where code = p_code;
  update public.pg_devices set code = p_new where code = p_code;
  update public.pg_code_moves set new_code = p_new where new_code = p_code;
  insert into public.pg_code_moves(old_code, new_code) values (p_code, p_new)
    on conflict (old_code) do update set new_code = excluded.new_code, moved_at = now();
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public._pg_check(text,text,text), public._pg_is_admin(text,text) from public, anon, authenticated;
grant execute on function public.pg_get2(text,text,text), public.pg_put2(text,text,jsonb,bigint),
  public.pg_devices_list(text,text), public.pg_device_action(text,text,text,text),
  public.pg_change_code(text,text,text) to anon, authenticated;
