# PG Manager

A standalone, installable PWA for managing a PG (paying guest) accommodation
business — rooms, tenants, rent and advance tracking, with phone tap-to-call
and vacate-date tracking.

## Design

- **Local-first**: all data is read/written to the browser's `localStorage`
  first, so the app opens and works instantly with zero internet. The app
  also asks the browser for persistent storage so the phone doesn't clear it
  when space runs low.
- **Optional cloud sync**: via Firebase Firestore. Configure it once in
  Settings → Cloud sync (paste your Firebase web config + a shared access
  code) and every device using the same config + code sees the same live
  data. Without it, the app still works, just local to that device.
- **Offline edits merge safely**: every room and tenant has its own
  `updatedAt` time, and deletions are remembered for 180 days. When a phone
  comes back online, its copy and the cloud copy are merged record by record
  inside a Firestore transaction, so two phones that both made changes while
  offline keep both sets of changes. If the *same* tenant was edited on two
  phones, the most recent edit to that tenant wins.
- **Installable**: `manifest.json` + `service-worker.js` make it installable
  to a phone's home screen as a standalone app. The service worker serves the
  app from its cache (so it opens with no internet) and refreshes the cache in
  the background when online. It also caches the Firebase SDK so sync can
  start even if the app was opened offline.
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
- `service-worker.js`: caches the app shell and Firebase SDK for offline use
- `icon-192.png` / `icon-512.png`: app icons
- `icon-maskable-192.png` / `icon-maskable-512.png`: full-bleed Android icons
- `apple-touch-icon.png`: iPhone home-screen icon
- `firestore.rules`: paste into your Firebase project's Firestore Rules tab
  if you use cloud sync

## Deploying

Any static host works (Netlify, Vercel, GitHub Pages, Firebase Hosting).

The quickest free option for this repo is **GitHub Pages**: repo Settings →
Pages → Source "Deploy from a branch" → branch `main`, folder `/ (root)` →
Save. After a minute the app is live at
`https://<your-github-username>.github.io/pg-manager/`.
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
