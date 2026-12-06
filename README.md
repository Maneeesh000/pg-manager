# PG Manager

A standalone, installable PWA for managing a PG (paying guest) accommodation
business — rooms, tenants, rent and advance tracking, with phone tap-to-call
and vacate-date tracking.

## Design

- **Local-first**: all data is read/written to the browser's `localStorage`
  first, so the app opens and works instantly with zero internet.
- **Optional cloud sync**: via Firebase Firestore. Configure it once in
  Settings → Cloud sync (paste your Firebase web config + a shared access
  code) and every device using the same config + code sees the same live
  data. Without it, the app still works — just local to that device.
- **Installable**: `manifest.json` + `service-worker.js` make it installable
  to a phone's home screen as a standalone app, with full offline caching of
  the app shell (`index.html`, icons, manifest).
- No build step. `index.html` is the entire app (inline CSS + JS). Static
  files only — deploy anywhere that serves static files.

## Files

- `index.html` — the app
- `manifest.json` — PWA manifest (name, icons, standalone display)
- `service-worker.js` — caches the app shell for true offline use
- `icon-192.png` / `icon-512.png` — app icons
- `firestore.rules` — paste into your Firebase project's Firestore Rules tab
  if you use cloud sync

## Deploying

Any static host works (Netlify, Vercel, GitHub Pages, Firebase Hosting).
For a **permanent** link (anonymous Netlify Drop deploys can expire),
either sign in when deploying on Netlify, or connect this repo to Netlify/
Vercel via their GitHub integration so it redeploys automatically on push.

## Cloud sync setup (optional, for multiple devices sharing one data set)

1. Create a free project at console.firebase.google.com.
2. Firestore Database → Create database → production mode.
3. Firestore → Rules tab → paste the contents of `firestore.rules` → Publish.
4. Project settings → Your apps → add a Web app → copy the `firebaseConfig`
   object (convert to strict JSON — quote the keys — before pasting into the
   app's Settings → Cloud sync box).
5. On the first device: paste the config, tap Generate for an access code,
   tap Connect.
6. On every other device: paste the *same* config and the *same* access
   code, tap Connect. All devices now sync through that one Firestore
   document (`pgmanager/{accessCode}`).

Treat the access code like a shared password — anyone with it (and the
config) can read and write the data.
