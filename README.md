# PG Manager

A standalone, installable PWA for managing a PG (paying guest) accommodation
business — rooms, tenants, rent and advance tracking, with phone tap-to-call
and vacate-date tracking.

## Design

- **Local-first**: all data is read/written to the browser's `localStorage`
  first, so the app opens and works instantly with zero internet. The app
  also asks the browser for persistent storage so the phone doesn't clear it
  when space runs low.
- **Optional sharing between phones**: built in, using one Supabase
  database (project `pg-manager`, Mumbai). The first phone taps Settings →
  "Share with other phones" → **Start sharing & get a code**; every other
  phone types that code under **I have a code**. Nothing else to set up.
  Without it, the app still works, just local to that phone.
- **Offline edits merge safely**: every room and tenant has its own
  `updatedAt` time, and deletions are remembered for 180 days. When a phone
  comes back online, its copy and the cloud copy are merged record by record
  inside a Firestore transaction, so two phones that both made changes while
  offline keep both sets of changes. If the *same* tenant was edited on two
  phones, the most recent edit to that tenant wins. Saves only go through if
  no other phone saved in between; otherwise the app merges again and
  retries. Open phones check for changes every 15 seconds and whenever the
  app is brought back to the front.
- **Installable**: `manifest.json` + `service-worker.js` make it installable
  to a phone's home screen as a standalone app. The service worker serves the
  app from its cache (so it opens with no internet) and refreshes the cache in
  the background when online.
- No build step. `index.html` is the entire app (inline CSS + JS). Static
  files only, so deploy anywhere that serves static files over HTTPS.

## Install it on your phone

Phones only install apps from an **HTTPS** link, so first put the app online
(see Deploying below). Then open the link on the phone:

- **Android (Chrome)**: tap **Install** in the app's top bar, or open the ⋮
  menu → **Install app** / **Add to Home screen**.
- **iPhone (Safari)**: tap the **Share** button → **Add to Home Screen**.

Settings → "Install on this phone" in the app shows the right steps for the
phone you're on. After installing, open it once while online; from then on it
works with no internet.

When you publish a new version, bump `VERSION` in `service-worker.js`. Phones
pick it up the next time the app is opened online and show a "Reload" bar.

## Files

- `index.html`: the app
- `manifest.json`: PWA manifest (name, icons, standalone display)
- `service-worker.js`: caches the app for offline use
- `icon-192.png` / `icon-512.png`: app icons
- `icon-maskable-192.png` / `icon-maskable-512.png`: full-bleed Android icons
- `apple-touch-icon.png`: iPhone home-screen icon
- `supabase/schema.sql`: the sync database (already applied to the
  `pg-manager` Supabase project)

## Deploying

Any static host works (Netlify, Vercel, GitHub Pages, Firebase Hosting).

The quickest free option for this repo is **GitHub Pages**: repo Settings →
Pages → Source "Deploy from a branch" → branch `main`, folder `/ (root)` →
Save. After a minute the app is live at
`https://<your-github-username>.github.io/pg-manager/`.
For a **permanent** link (anonymous Netlify Drop deploys can expire),
either sign in when deploying on Netlify, or connect this repo to Netlify/
Vercel via their GitHub integration so it redeploys automatically on push.

## How sharing is protected

The app only holds Supabase's public *publishable* key, which is meant to be
shipped in apps. That key can't touch the `pg_docs` table directly; it can
only call `pg_get(code)` and `pg_put(code, data, version)`, which need the
exact 20-character access code. There's no way to list codes or read data
without one. Treat the access code like a password: anyone who has it can see
and change that data. To cut someone off, tap "Stop sharing" on every phone
and start sharing again to get a new code.

Supabase's security check flags these two functions as "callable without
signing in". That is intentional here: the access code is the sign-in.

## Automatic WhatsApp (optional)
Rent reminders and receipts can be sent automatically from the PG's own WhatsApp Business number through Meta's WhatsApp Cloud API. Server side: `supabase/whatsapp_auto.sql` (tables, RPCs `wa_get`/`wa_save`, a pg_cron job every 15 minutes) and the Edge Function `supabase/functions/wa-auto` (deployed with JWT check off; it checks the cron key or the phone's access itself). The Meta token is saved from the admin phone into `wa_settings`, which no app key can read; nothing secret is in this repo. Setup steps: [docs/whatsapp-setup.md](docs/whatsapp-setup.md).
