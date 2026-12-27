# VaultMed

A self-hosted, free-tier ($0/month) Progressive Web App (PWA) for organizing, searching, and sharing family medical reports, prescriptions, lab results, and current medicines.

> **Disclaimer:** VaultMed is a document filing system, not a medical tool. Original PDFs and images remain the sole source of truth. The application does not provide clinical advice or infer medicine dosages or schedules.

---

## Key Features

- **Private Access Control:** Sign in with Google OAuth or Email OTP. Access is restricted by a Postgres allowlist with an in-app admin panel (`Settings → Who Can Use VaultMed`) to add or remove members.
- **Self-Service Access Requests:** Uninvited family members can sign in with Google and submit a 1-tap access request without typing an email address. Admins approve or decline requests inside the app; the requester's waiting screen polls silently and unlocks upon approval. Includes a pre-filled WhatsApp notification link and an optional Resend email hook.
- **Document & Batch Upload:** Save a multi-page visit as a single record (**One Report**) or upload up to 15 independent files (**Many Files**). Supports camera capture, drag-and-drop, clipboard paste (`Ctrl+V` / `Cmd+V`), automatic client-side WebP/JPEG compression, 90° rotation, and Android Web Share Target.
- **Deterministic Search & Lab Trends:** Full-text Postgres search with synonym expansion (for example, `sugar` matching `HbA1c`, `FBS`, and `Diabetes`), member alias resolution, canonicalized lab trend sparklines, and optional citation-grounded Q&A (`Ask AI`).
- **Medicines Tracker:** Record printed strips, bottles, and eye drop boxes with brand name, ingredients, strength, form, status (**Taking Now** / **Stopped**), prescription links, and manually selected timing pills (**Morning**, **Afternoon**, **Night**).
- **Health Cards & Sharing:** Per-member printable Health Cards, native OS file sharing, expiring temporary links (`1h`, `24h`, `7d`), direct downloads (auto-ZIP for more than 3 files), and downloadable `.ics` follow-up calendar reminders.
- **Offline Hospital Mode:** Caches family profiles, medicines, recent records, and selected Google Fonts locally. Individual PDFs and images can be saved for offline viewing via the Cache API.
- **30-Day Soft-Delete Trash:** Deleted reports and medicines move to **Recently Deleted** for 30 days with a 1-tap Undo toast, restore, and permanent deletion (including Storage cleanup).
- **Accessibility & Plain Language:** Everyday interface copy, per-device **Normal / Large (`A+`)** text scaling, a built-in **Help & Simple Guide** (`/help`), plain-language error translation, and a global crash recovery screen.
- **Theming & Typography:** 43 built-in Light, Dark, Heritage, Muted, Classic, and Vibrant color themes with pre-paint zero-flash initialization, plus a Google Fonts browser (54 curated fonts and custom font loading).
- **Portable Backups:** Export a JSON metadata index or a full organized ZIP archive containing every PDF, report photo, and medicine image.

---

## Security & Privacy Model

- **Private Object Storage:** Files are stored in a non-public Supabase Storage bucket and served through short-lived signed URLs.
- **Row Level Security (RLS):** All database tables restrict access `TO authenticated` using `SECURITY DEFINER` helpers isolated in the non-exposed `private` schema (`set search_path = ''`).
- **Admin Safeguards:** A database trigger prevents deleting or demoting the last remaining admin account.
- **Request Spam Prevention:** Access requests require a verified sign-in, are limited to one row per email, and prevent declined users from resetting their own status.
- **Optional AI Controls:** The application operates manually by default. If Google Gemini AI is enabled, note that Google's free tier may review submitted data; redact sensitive identifiers or use a billed API key / Manual mode.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS v4 |
| PWA & Offline | `vite-plugin-pwa` (Workbox `injectManifest`), IndexedDB (`idb-keyval`), Cache API |
| Backend & Auth | Supabase Free (Postgres, FTS, RLS, Auth, Private Storage) |
| Hosting | Netlify, Vercel, or Cloudflare Pages (Free tier, HTTPS required) |
| Optional AI | Google Gemini API (per-device key in Settings or build-time env var) |
| Optional Email | Zero-dependency Netlify Function + Resend Free (100 emails/day) |

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the database schema and system design.

---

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
2. Open **SQL Editor** and run the five migrations in strict order:
   1. `supabase/migrations/0001_phase1_init.sql`
   2. `supabase/migrations/0002_phase2_medicines.sql`
   3. `supabase/migrations/0003_phase3_enrichment.sql`
   4. `supabase/migrations/0004_admin_and_trash.sql`
   5. `supabase/migrations/0005_access_requests.sql`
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

Detailed instructions are available in [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

### 4. Deploy to a Static Host
Import the forked repository into **Netlify** (recommended if using the optional email function), **Vercel**, or **Cloudflare Pages**:

- **Build command:** `npm run build`
- **Publish / Output directory:** `dist`
- **Environment variables:**
  - `VITE_SUPABASE_URL` — Supabase Project URL
  - `VITE_SUPABASE_ANON_KEY` — Supabase Publishable / Anon Key

SPA route fallback is included via `public/_redirects`.

### 5. Optional Configuration
- **AI Auto-Fill (Google Gemini):** Configure a key per device in **Settings → Auto-Fill with AI**, or set `VITE_GEMINI_API_KEY` at build time. Note that `VITE_` variables are bundled into client assets; proxy requests through a serverless function if using a billed key.
- **Access-Request Email Alerts (Resend):** Set `RESEND_API_KEY` and `ADMIN_NOTIFY_EMAIL` in Netlify environment variables to activate [`netlify/functions/notify-access-request.mjs`](netlify/functions/notify-access-request.mjs). Without these variables, the in-app approval queue and WhatsApp link still operate with no external service.
- **Keep-Alive Workflow:** Supabase Free projects pause after 7 days of inactivity. Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` as GitHub repository secrets (**Settings → Secrets and variables → Actions**) to enable `.github/workflows/keep-supabase-awake.yml`, which pings `/auth/v1/health` every 5 days without accessing any database tables.

### 6. Install as a PWA
- **Android (Chrome):** Open the deployed URL and tap **Install App** (or menu → **Add to Home screen**). Once installed, PDFs and images can be shared directly from WhatsApp into VaultMed.
- **iPhone / iPad (Safari):** Tap **Share → Add to Home Screen**.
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
