// wa-auto: sends rent reminders and payment receipts on WhatsApp through
// Meta's WhatsApp Cloud API, using the PG's own approved message templates.
//
// Called by:
//  - pg_cron every 15 minutes  ({action:"cron"} + x-cron-key header)
//  - a phone right after it syncs a payment ({action:"run", code, device})
//  - the admin phone's "Send test message" ({action:"test", code, device, phone})
//
// The Meta token lives only in the wa_settings table (no app key can read it).
// Tenant numbers are only ever sent to Meta. Deployed with verify_jwt off because
// it checks the cron key / phone access itself.
import { createClient } from "npm:@supabase/supabase-js@2";

const GRAPH = "https://graph.facebook.com/v25.0";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---- Dates, in India time ----
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad2 = (n: number) => String(n).padStart(2, "0");
function istNow() {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000);
  return { ymd: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}
function istYMD(ts: string | null) {
  return ts ? new Date(new Date(ts).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10) : "";
}
function addDays(ymd: string, n: number) {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function addMonths(m: string, n: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1);
}
const fmtLong = (ymd: string) =>
  ymd ? pad2(Number(ymd.slice(8, 10))) + " " + MONTHS[Number(ymd.slice(5, 7)) - 1] + " " + ymd.slice(0, 4) : "";
const rupees = (n: number) => Math.round(n).toLocaleString("en-IN");

// ---- Same rent rules as the app (index.html) ----
type Tenant = Record<string, any>;
const rentStartOf = (t: Tenant) => t.rentStart || t.joinDate || "";
function dueDateFor(t: Tenant, m: string) {
  const start = rentStartOf(t);
  const day = start ? Number(start.slice(8, 10)) || 1 : 1;
  const [y, mo] = m.split("-").map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return m + "-" + pad2(Math.min(day, last));
}
function paymentOf(t: Tenant, m: string) {
  const p = t.payments && t.payments[m];
  if (!p) return null;
  if (p === true) return { amount: Number(t.rent || 0), date: "", legacy: true };
  return { amount: Number(p.amount || 0), date: String(p.date || ""), legacy: false };
}
function rentPeriod(t: Tenant, m: string) {
  return fmtLong(dueDateFor(t, m)) + " to " + fmtLong(addDays(dueDateFor(t, addMonths(m, 1)), -1));
}
function waNumber(phone: unknown) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "0") d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  return d.length >= 11 && d.length <= 15 ? d : "";
}
// Meta rejects empty values, new lines and long runs of spaces in template values.
const clean = (s: unknown, fallback = "-") => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || fallback;

type Settings = Record<string, any>;

async function sendTemplate(s: Settings, to: string, template: string, values: string[]) {
  const res = await fetch(`${GRAPH}/${s.phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: template,
        language: { code: s.lang || "en" },
        components: [{ type: "body", parameters: values.map((v) => ({ type: "text", text: clean(v) })) }],
      },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.messages?.[0]?.id) return { ok: true, wamid: String(body.messages[0].id) };
  const e = body?.error || {};
  const code = Number(e.code || 0);
  // Problems with the setup (token, number id, template) rather than with one tenant.
  const setup = res.status === 401 || code === 190 || code === 10 || code === 200 || code === 100 ||
    (code >= 132000 && code <= 132016) || code === 133010;
  const msg = [e.error_user_msg || e.message || `HTTP ${res.status}`, e.error_data?.details].filter(Boolean).join(" · ");
  return { ok: false, setup, error: `${msg}${code ? ` (code ${code})` : ""}`.slice(0, 400) };
}

type Job = { tenant: Tenant; kind: string; ref: string; template: string; values: string[] };

async function runFor(code: string) {
  const { data: s } = await db.from("wa_settings").select("*").eq("code", code).maybeSingle();
  if (!s || !s.enabled || !s.token || !s.phone_number_id) return { code: code.slice(0, 4), skipped: "off" };
  const { data: doc } = await db.from("pg_docs").select("data").eq("code", code).maybeSingle();
  const data = (doc?.data || {}) as Record<string, any>;
  const deleted = data.deleted || {};
  const tenants: Tenant[] = (data.tenants || []).filter((t: Tenant) => t && t.id && !deleted["tenant:" + t.id]);
  const cfg = (data.config || []).find((c: any) => c && c.id === "pg") || {};
  const pgName = clean(cfg.name, "your PG");
  const payDetails = cfg.upi ? "UPI ID " + cfg.upi : "please pay at the PG office";

  const now = istNow();
  const today = now.ymd;
  const month = today.slice(0, 7);
  const enabledDay = istYMD(s.enabled_at) || today;
  const jobs: Job[] = [];

  for (const t of tenants) {
    for (const m of [addMonths(month, -1), month]) {
      const due = dueDateFor(t, m);
      const start = rentStartOf(t);
      const rent = Number(t.rent || 0);
      if (start && due < start) continue;
      const p = paymentOf(t, m);

      // Receipt: a payment recorded since automatic messages were switched on.
      if (s.send_receipts && p && !p.legacy && p.amount > 0 && p.date && p.date >= enabledDay && p.date >= addDays(today, -7) && p.date <= today) {
        jobs.push({
          tenant: t, kind: "receipt", ref: `${m}:${p.amount}`, template: s.receipt_template,
          values: [t.name, pgName, rupees(p.amount), t.roomId, fmtLong(p.date), rentPeriod(t, m), rupees(Math.max(rent - p.amount, 0))],
        });
      }

      // Reminders: on the due date (or a few days before), and once more later if still unpaid.
      if (!s.send_reminders || now.hour < s.send_hour) continue;
      if (t.vacateDate && t.vacateDate <= due) continue;
      const balance = rent - (p ? p.amount : 0);
      if (rent <= 0 || balance <= 0) continue;
      const remindValues = [t.name, pgName, rupees(balance), t.roomId, fmtLong(due), payDetails];
      const first = addDays(due, -(s.remind_days_before || 0));
      if (today >= first && today <= addDays(due, 3)) {
        jobs.push({ tenant: t, kind: "reminder", ref: m, template: s.reminder_template, values: remindValues });
      }
      if (s.remind_again_after > 0) {
        const again = addDays(due, s.remind_again_after);
        if (today >= again && today <= addDays(again, 3)) {
          jobs.push({ tenant: t, kind: "reminder2", ref: m, template: s.reminder_template, values: remindValues });
        }
      }
    }
  }

  let sent = 0, failed = 0, setupError = "";
  for (const j of jobs.slice(0, 400)) {
    const to = waNumber(j.tenant.phone);
    // Claim the message first; the unique key stops it going out twice.
    const { data: row } = await db.from("wa_log")
      .upsert({ code, tenant_id: String(j.tenant.id), kind: j.kind, ref: j.ref, phone_last4: to.slice(-4), status: to ? "sending" : "skipped", error: to ? "" : "No valid phone number" },
        { onConflict: "code,tenant_id,kind,ref", ignoreDuplicates: true })
      .select("id").maybeSingle();
    if (!row || !to) continue;
    const r = await sendTemplate(s, to, j.template, j.values);
    if (r.ok) {
      sent++;
      await db.from("wa_log").update({ status: "sent", wamid: r.wamid }).eq("id", row.id);
    } else if (r.setup) {
      // Fix the setup and it will be tried again; stop for now.
      await db.from("wa_log").delete().eq("id", row.id);
      setupError = r.error!;
      await db.from("wa_log").upsert({ code, tenant_id: "-", kind: "error", ref: today + ":" + pad2(now.hour), status: "failed", error: r.error },
        { onConflict: "code,tenant_id,kind,ref", ignoreDuplicates: true });
      break;
    } else {
      failed++;
      await db.from("wa_log").update({ status: "failed", error: r.error }).eq("id", row.id);
    }
  }
  return { code: code.slice(0, 4), due: jobs.length, sent, failed, setupError };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { /* empty */ }

  try {
    if (body.action === "cron") {
      const { data: k } = await db.from("wa_internal").select("cron_key").eq("id", 1).single();
      if (!k || req.headers.get("x-cron-key") !== k.cron_key) return json({ error: "forbidden" }, 403);
      const { data: rows } = await db.from("wa_settings").select("code").eq("enabled", true);
      const out = [];
      for (const r of rows || []) out.push(await runFor(r.code));
      return json({ ok: true, out });
    }

    const code = String(body.code || ""), device = String(body.device || "");
    const { data: role } = await db.rpc("wa_auth", { p_code: code, p_device: device });
    if (role !== "admin" && role !== "member") return json({ ok: false, error: "This phone has no access." }, 403);

    if (body.action === "run") return json({ ok: true, ...(await runFor(code)) });

    if (body.action === "test") {
      if (role !== "admin") return json({ ok: false, error: "Only the admin phone can send a test." }, 403);
      const { data: s } = await db.from("wa_settings").select("*").eq("code", code).maybeSingle();
      if (!s || !s.token || !s.phone_number_id) return json({ ok: false, error: "Save the phone number ID and token first." });
      const to = waNumber(body.phone);
      if (!to) return json({ ok: false, error: "Type a 10-digit mobile number." });
      const { data: doc } = await db.from("pg_docs").select("data").eq("code", code).maybeSingle();
      const cfg = ((doc?.data as any)?.config || []).find((c: any) => c && c.id === "pg") || {};
      const today = istNow().ymd;
      const which = body.kind === "receipt" ? "receipt" : "reminder";
      const values = which === "receipt"
        ? ["Test tenant", clean(cfg.name, "your PG"), "5,000", "101", fmtLong(today), fmtLong(today) + " to " + fmtLong(addDays(addMonths(today.slice(0, 7), 1) + today.slice(7), -1)), "0"]
        : ["Test tenant", clean(cfg.name, "your PG"), "5,000", "101", fmtLong(today), cfg.upi ? "UPI ID " + cfg.upi : "please pay at the PG office"];
      const r = await sendTemplate(s, to, which === "receipt" ? s.receipt_template : s.reminder_template, values);
      await db.from("wa_log").insert({ code, tenant_id: "-", kind: "test", ref: crypto.randomUUID(), phone_last4: to.slice(-4), status: r.ok ? "sent" : "failed", error: r.ok ? "" : r.error });
      return json(r.ok ? { ok: true } : { ok: false, error: r.error });
    }
    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
