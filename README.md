# VaultMed

A self-hosted, free-tier ($0/month) Progressive Web App (PWA) for organizing, searching, and sharing family medical reports, prescriptions, lab results, and current medicines.

> **Disclaimer:** VaultMed is a document filing system, not a medical tool. Original PDFs and images remain the sole source of truth. The application does not provide clinical advice or infer medicine dosages or schedules.

---

## Key Features

- **Private Access Control & 3-Mode Privacy Spaces:** Sign in with Google OAuth or Email OTP. Access is restricted by a Postgres allowlist with an in-app admin panel (`Settings → Spaces & Family → Members`). Everyone shares one unified Vault timeline with 3 clear upload modes: **Public** (default, visible to all VaultMed members), **Space** (unlocked by admin **Own space: ON**, visible only to chosen Space members), and **Private** (visible only to the uploader). Users can switch modes with an optional retroactive move for existing reports and flip individual or bulk reports between **Public**, **Space**, and **Private** right from their **Profile** page.
- **Self-Service Access Requests & Push Alerts:** Uninvited family members can sign in with Google and submit a 1-tap access request without typing an email address. Admins approve or decline requests inside the app; optional free **Web Push (VAPID)** alerts notify admins instantly when someone requests access, and the waiting screen unlocks automatically upon approval.
- **Server-Proxied AI Auto-Fill (`gemini-3.5-flash-lite`):** Optional built-in Google Gemini integration via a private serverless endpoint (`/api/ai-extract`) keeps the API key off client browsers and includes a daily free-tier quota tracker in Settings. **Type Myself** (manual) mode remains available anytime.
- **Document & Batch Upload with Draft Recovery:** Save a multi-page visit as a single record (**One Report**) or upload up to 15 independent files (**Many Files**). Supports camera capture, drag-and-drop, clipboard paste (`Ctrl+V` / `Cmd+V`), automatic WebP/JPEG compression, 90° rotation, 3-step progress tracking, metadata draft auto-save, and Android Web Share Target.
- **Deterministic Search, Glossary & Lab Trends:** Full-text Postgres search with synonym expansion (for example, `sugar` matching `HbA1c`, `FBS`, and `Diabetes`), member alias resolution, canonicalized lab trend sparklines, offline plain-English lab test explanations, and optional citation-grounded Q&A (`Ask AI`).
- **Medicines Tracker:** Record printed strips, bottles, and eye drop boxes with brand name, ingredients, strength, form, status (**Taking Now** / **Stopped**), live search, 1-tap **Share List**, prescription links, and manually selected timing pills (**Morning**, **Afternoon**, **Night**).
- **Health Cards, Visit Mode & Pin to Home:** Per-member printable Health Cards with consistent avatar color coding, **Pin to Home** launchpad for favorite family members and key reports (per-device, with 1-tap encrypted **Keep offline** toggle), full-screen high-contrast **Doctor Visit Mode** (`/members/:id/visit`), native OS file sharing, expiring temporary links (`1h`, `24h`, `7d`), direct downloads (auto-ZIP for more than 3 files), and downloadable `.ics` follow-up calendar reminders.
- **PWA Polish & Quick Account Menu:** App icon shortcuts (`Add Report`, `Medicines`, `Family`), dynamic `<meta name="theme-color">` matching all 43 themes before first paint, decluttered mobile top bar with a quick Account Sheet, **Settings Search**, and **Daily Routine** (`Morning / Afternoon / Night`) pillbox view on Medicines.
- **Full Account Profiles (`/profiles` & `/profiles/:userId`):** Every family account holder gets a profile with Google or custom uploaded avatar photo (`256×256px` WebP, client-compressed), full name, relation/bio, a privacy toggle for showing Family Vault uploads on their profile (ON by default; Private Space & *Only me* reports always stay hidden), and a scoped search bar inside each profile's uploads. Keeps **Patient Health Cards** clearly separated from **Account Profiles**.
- **Encrypted Offline Mode & Upload Queue:** Snapshots, pinned PDFs/photos, and queued offline uploads are locked with **AES-GCM 256-bit encryption** using a non-extractable per-user Web Crypto key. Reports captured without signal queue encrypted in IndexedDB and auto-upload once connectivity returns. Optional 4–6 digit **App Lock PIN** protects shared devices.
- **30-Day Soft-Delete Trash:** Deleted reports and medicines move to **Recently Deleted** for 30 days with a 1-tap Undo toast, restore, and permanent deletion (including Storage cleanup).
- **Accessibility & Back Gestures:** WCAG 2.2 AA contrast across all 43 themes (including `≥3.0:1` input borders), modal keyboard focus traps, destructive confirmation dialogs defaulting focus to **Cancel**, `≥44×44px` touch targets, 1-tap **Easy Reading Mode** (`A+` text + `Atkinson Hyperlegible`), proper browser/hardware back gestures (`useAppBack` / `useModalHistory`), built-in **Help & Simple Guide** (`/help`), and plain-language error messages.
- **Theming & Typography:** 43 built-in Light, Dark, Heritage, Muted, Classic, and Vibrant color themes with pre-paint zero-flash initialization, plus a Google Fonts browser (54 curated fonts and custom font loading).
- **Portable Backups:** Export a JSON metadata index or a full organized ZIP archive containing every PDF, report photo, and medicine image.

---

## Security & Privacy Model

- **Private Object Storage:** Files live in a non-public Supabase Storage bucket and are served through short-lived signed URLs, enforced by Postgres Storage RLS policies aligned with Private Spaces and per-document sharing.
- **Row Level Security (RLS):** All database tables restrict access `TO authenticated` using `SECURITY DEFINER` helpers isolated in the non-exposed `private` schema (`set search_path = ''`).
- **Encrypted Offline Storage:** Offline snapshots, pinned blobs, and pending upload queues use AES-GCM 256-bit encryption with a non-extractable per-user `CryptoKey`. Signing out, losing access, or switching accounts wipes ciphertext and keys automatically.
- **Optional App Lock PIN:** Salted PBKDF2-SHA256 (`150,000` iterations) with 5-attempt cooldown and configurable auto-lock timeout (`1m`, `5m`, `15m`, `60m`).
- **Admin Safeguards:** A database trigger prevents deleting or demoting the last remaining admin account.
- **Request Spam Prevention:** Access requests require a verified sign-in, are limited to one row per email, and prevent declined users from resetting their own status.
- **AI Privacy Controls:** Google Gemini's free tier may review submitted images to improve its models; redact sensitive identifiers or switch to **Type Myself** / use a billed API key if required.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS v4 |
| PWA & Offline | `vite-plugin-pwa` (Workbox `injectManifest`), IndexedDB (`idb-keyval`), Cache API, Web Crypto API |
| Backend & Auth | Supabase Free (Postgres, FTS, RLS, Auth, Private Storage) |
| Hosting | Vercel Free (recommended) or Netlify Free (HTTPS required) |
| Optional AI | Google Gemini (`gemini-3.5-flash-lite`) via private `/api/ai-extract` serverless proxy |
| Optional Alerts | Web Push (`web-push` / VAPID) + optional Resend Free (100 emails/day) via `/api/notify-access-request` |

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the database schema and system design.

---

## Native Android Companion App
VaultMed also includes a native **Kotlin + Jetpack Compose** Android app sharing this exact Supabase backend, featuring the unified **5-slot floating pill nav bar**, **4 theme-synced home-screen widgets**, **biometric App Lock**, **3.6s fresh-install intro with synthesized jingle**, and optional **GitHub Releases self-updates**. See the companion Android repository (`VaultMed-Android`) to build and sign your own APK (`~4.7 MB`).

## Self-Hosting Guide ($0/month)

### 1. Fork the Repository
Fork this repository on GitHub. For local development, clone the fork and install dependencies:

```bash
git clone https://github.com/YOUR_USERNAME/VaultMed.git
cd VaultMed
npm install
```

### 2. Configure Supabase
1. Create a free project at [supabase.com](https://supabase.com) in a region near the users.
2. Open **SQL Editor** and run all twelve migrations in strict order:
   1. `supabase/migrations/0001_phase1_init.sql`
   2. `supabase/migrations/0002_phase2_medicines.sql`
   3. `supabase/migrations/0003_phase3_enrichment.sql`
   4. `supabase/migrations/0004_admin_and_trash.sql`
   5. `supabase/migrations/0005_access_requests.sql`
   6. `supabase/migrations/0006_push_notifications.sql`
   7. `supabase/migrations/0007_private_spaces.sql`
   8. `supabase/migrations/0008_account_display_names.sql`
   9. `supabase/migrations/0009_fix_spaces_rls_and_rpc.sql`
   10. `supabase/migrations/0010_account_profiles.sql`
   11. `supabase/migrations/0011_three_mode_spaces.sql`
   12. `supabase/migrations/0012_link_accounts_to_members.sql`
3. Promote the initial administrator account (lowercase email):
   ```sql
   insert into public.allowed_emails (email, label, role)
   values ('your.email@gmail.com', 'Admin', 'admin')
   on conflict (email) do update
     set role = 'admin',
         label = coalesce(public.allowed_emails.label, 'Admin');
   ```
4. Copy the **Project URL** and **Publishable / Anon Key** from **Project Settings → API**. Do not expose the `service_role` key in client code.

### 3. Enable Authentication
In **Supabase → Authentication**:
- **URL Configuration:** Add `http://localhost:5173` and the deployed HTTPS origin to **Site URL** and **Redirect URLs**.
- **Providers → Google:** Create a Web OAuth 2.0 Client in Google Cloud Console, paste the Supabase callback URL into **Authorized redirect URIs**, and save the Client ID and Client Secret in Supabase.
- **Providers → Email:** Enabled by default. Keep **Confirm email** enabled and **Anonymous sign-ins** disabled.
- **Sessions:** Confirm **Time-box user sessions** and **Inactivity timeout** are turned off so returning devices stay signed in.

Detailed instructions are available in [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

### 4. Deploy to Static Hosting
Import the forked repository into **Vercel** (recommended, free Hobby tier) or **Netlify**:

- **Build command:** `npm run build`
- **Publish / Output directory:** `dist`
- **Required environment variables:**
  - `VITE_SUPABASE_URL` — Supabase Project URL
  - `VITE_SUPABASE_ANON_KEY` — Supabase Publishable / Anon Key

SPA route fallback and serverless function routing are configured in [`vercel.json`](vercel.json) (Vercel) and [`netlify.toml`](netlify.toml) + `public/_redirects` (Netlify).

### 5. Optional Environment Variables
- **AI Auto-Fill (Google Gemini):** Set `GEMINI_API_KEY` (**server-side only**, mark as secret) and optionally `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`) to enable automatic extraction via `/api/ai-extract` without exposing the key in browser assets.
- **Access-Request Push Alerts ($0 Web Push / VAPID):** Set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret), `VAPID_SUBJECT` (`mailto:admin@example.com`), and `SUPABASE_SERVICE_ROLE_KEY` (secret).
- **Access-Request Email Alerts (Resend Free):** Set `RESEND_API_KEY` (secret) and `ADMIN_NOTIFY_EMAIL` to activate email notifications alongside the in-app approval queue and WhatsApp link.
- **Keep-Alive Workflow:** Supabase Free projects pause after 7 days of inactivity. Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` as GitHub repository secrets (**Settings → Secrets and variables → Actions**) to enable `.github/workflows/keep-supabase-awake.yml`, which pings `/auth/v1/health` every 5 days without accessing any database tables.

### 6. Install as a PWA
- **Android (Chrome):** Open the deployed URL and tap **Install App** (or menu → **Add to Home screen**). Once installed, PDFs and images can be shared directly from WhatsApp into VaultMed.
- **iPhone / iPad (Safari):** Tap **Share → Add to Home Screen** (required on iOS 16.4+ to enable Web Push alerts).
- **Windows / macOS / Linux (Chrome / Edge):** Select the install icon in the browser address bar.

---

## Local Development

```bash
cp .env.example .env   # populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm install
npm run dev            # start Vite dev server (http://localhost:5173)
npm run typecheck      # run TypeScript type checks
npm test               # run Vitest unit tests
npm run build          # build production bundle and service worker
```

---

## License

Released under the [MIT License](LICENSE).
