-- Automatic WhatsApp rent reminders and receipts through Meta's WhatsApp Cloud API
-- (applied to the live project as migration "whatsapp_auto", Dec 2026).
--
-- How it works:
--  * The admin phone saves the Meta "phone number ID" and access token in the app
--    (Settings -> Automatic WhatsApp). They are kept only in wa_settings, which no
--    app key can read. Nothing secret is in this repository.
--  * The Edge Function "wa-auto" (supabase/functions/wa-auto) reads the shared data,
--    works out who is due / who just paid, and sends approved Meta templates.
--  * pg_cron runs it every 15 minutes. Phones also nudge it right after a payment is
--    synced so the receipt goes out within seconds.
--  * wa_log remembers every message, so nobody gets the same reminder or receipt twice.
--    It stores only the tenant's id and the last 4 digits of the number.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.wa_settings (
  code text primary key references public.pg_docs(code) on update cascade on delete cascade,
  enabled boolean not null default false,
  phone_number_id text not null default '',
  token text not null default '',
  reminder_template text not null default 'rent_reminder',
  receipt_template text not null default 'rent_receipt',
  lang text not null default 'en',
  send_reminders boolean not null default true,
  send_receipts boolean not null default true,
  remind_days_before int not null default 0 check (remind_days_before between 0 and 10),
  remind_again_after int not null default 3 check (remind_again_after between 0 and 20),
  send_hour int not null default 9 check (send_hour between 0 and 23),
  enabled_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.wa_log (
  id bigserial primary key,
  code text not null references public.pg_docs(code) on update cascade on delete cascade,
  tenant_id text not null,
  kind text not null,          -- reminder | reminder2 | receipt | test
  ref text not null,           -- e.g. 2026-12 or 2026-12:5000
  phone_last4 text not null default '',
  status text not null,        -- sending | sent | failed | skipped
  error text not null default '',
  wamid text not null default '',
  created_at timestamptz not null default now(),
  unique (code, tenant_id, kind, ref)
);
create index if not exists wa_log_code_time on public.wa_log (code, created_at desc);

-- Secret the cron job sends to the function, made here so it never sits in the repo.
create table if not exists public.wa_internal (
  id int primary key default 1 check (id = 1),
  cron_key text not null default encode(extensions.gen_random_bytes(24), 'hex')
);
insert into public.wa_internal (id) values (1) on conflict do nothing;

alter table public.wa_settings enable row level security;
alter table public.wa_log enable row level security;
alter table public.wa_internal enable row level security;
revoke all on public.wa_settings, public.wa_log, public.wa_internal from anon, authenticated;

-- Used by the Edge Function (service role) to check the phone calling it.
create or replace function public.wa_auth(p_code text, p_device text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_code is null or char_length(p_code) < 12 or char_length(p_code) > 64 then return 'no'; end if;
  if public._pg_check(p_code, p_device, '') <> 'ok' then return 'no'; end if;
  return case when public._pg_is_admin(p_code, p_device) then 'admin' else 'member' end;
end; $$;
revoke all on function public.wa_auth(text,text) from public, anon, authenticated;
grant execute on function public.wa_auth(text,text) to service_role;

-- Settings as the app sees them: never the token itself, only whether one is saved.
create or replace function public.wa_get(p_code text, p_device text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st text; s public.wa_settings;
begin
  st := public._pg_check(p_code, p_device, '');
  if st <> 'ok' then return jsonb_build_object('status', st); end if;
  select * into s from public.wa_settings where code = p_code;
  return jsonb_build_object('status','ok','admin', public._pg_is_admin(p_code, p_device),
    'settings', case when s.code is null then null else jsonb_build_object(
      'enabled', s.enabled, 'phone_number_id', s.phone_number_id, 'token_set', s.token <> '',
      'reminder_template', s.reminder_template, 'receipt_template', s.receipt_template, 'lang', s.lang,
      'send_reminders', s.send_reminders, 'send_receipts', s.send_receipts,
      'remind_days_before', s.remind_days_before, 'remind_again_after', s.remind_again_after,
      'send_hour', s.send_hour) end,
    'log', coalesce((select jsonb_agg(l order by l.created_at desc) from (
      select tenant_id, kind, ref, phone_last4, status, error, created_at from public.wa_log
      where code = p_code order by created_at desc limit 40) l), '[]'::jsonb));
end; $$;

-- Only the admin phone can change the settings. An empty token keeps the saved one.
create or replace function public.wa_save(p_code text, p_device text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare was boolean; now_on boolean := coalesce((p->>'enabled')::boolean, false);
begin
  if public._pg_check(p_code, p_device, '') <> 'ok' or not public._pg_is_admin(p_code, p_device) then
    return jsonb_build_object('ok', false, 'error', 'Only the admin phone can change this.');
  end if;
  if not exists (select 1 from public.pg_docs where code = p_code) then
    return jsonb_build_object('ok', false, 'error', 'Sync this phone once first.');
  end if;
  insert into public.wa_settings (code) values (p_code) on conflict do nothing;
  select enabled into was from public.wa_settings where code = p_code;
  update public.wa_settings set
    enabled = now_on,
    phone_number_id = left(regexp_replace(coalesce(p->>'phone_number_id', phone_number_id), '\D', '', 'g'), 30),
    token = case when coalesce(p->>'token','') <> '' then left(trim(p->>'token'), 1000) else token end,
    reminder_template = left(coalesce(nullif(trim(p->>'reminder_template'),''), reminder_template), 60),
    receipt_template = left(coalesce(nullif(trim(p->>'receipt_template'),''), receipt_template), 60),
    lang = left(coalesce(nullif(trim(p->>'lang'),''), lang), 10),
    send_reminders = coalesce((p->>'send_reminders')::boolean, send_reminders),
    send_receipts = coalesce((p->>'send_receipts')::boolean, send_receipts),
    remind_days_before = least(greatest(coalesce((p->>'remind_days_before')::int, remind_days_before), 0), 10),
    remind_again_after = least(greatest(coalesce((p->>'remind_again_after')::int, remind_again_after), 0), 20),
    send_hour = least(greatest(coalesce((p->>'send_hour')::int, send_hour), 0), 23),
    enabled_at = case when now_on and not was then now() else enabled_at end,
    updated_at = now()
  where code = p_code;
  return jsonb_build_object('ok', true);
end; $$;

grant execute on function public.wa_get(text,text), public.wa_save(text,text,jsonb) to anon, authenticated;

-- Every 15 minutes: run the sender for every PG that has it switched on.
select cron.unschedule('wa-auto') where exists (select 1 from cron.job where jobname = 'wa-auto');
select cron.schedule('wa-auto', '*/15 * * * *', $cron$
  select net.http_post(
    url := 'https://ytbnirrgicgxwgndtifd.supabase.co/functions/v1/wa-auto',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-cron-key', (select cron_key from public.wa_internal where id = 1)),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.wa_settings where enabled);
$cron$);
