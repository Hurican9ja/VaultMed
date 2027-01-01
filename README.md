<div align="center">

<img src="public/mark.svg" alt="VaultMed logo" width="88" height="88" />

# VaultMed

**Your family's medical records, prescriptions, and lab trends — organized, private, and ready offline for $0/month.**

<p>
  <a href="https://vault-med.vercel.app"><img src="https://img.shields.io/badge/Live_Demo-vault--med.vercel.app-1791A4?style=flat-square&logo=vercel&logoColor=white" alt="Live Demo" /></a>
  <a href="https://github.com/Hurican9ja/VaultMed-Releases/releases/latest"><img src="https://img.shields.io/badge/Android-v1.3.2-0C6170?style=flat-square&logo=android&logoColor=white" alt="Android v1.3.2" /></a>
  <img src="https://img.shields.io/badge/Cost-$0%2Fmonth-15803d?style=flat-square" alt="$0/month" />
  <img src="https://img.shields.io/badge/React-19-20232a?style=flat-square&logo=react&logoColor=61dafb" alt="React 19" />
  <img src="https://img.shields.io/badge/Supabase-Postgres_%2B_RLS-3ecf8e?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-F06B60?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="#features">Features</a> •
  <a href="#screenshots">Screenshots</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#self-hosting-guide">Self-Host ($0/mo)</a> •
  <a href="#android-companion-app">Android App</a> •
  <a href="#security--privacy">Security</a>
</p>

</div>

---

VaultMed is a self-hosted Progressive Web App (with a native [Android companion app](https://github.com/Hurican9ja/VaultMed-Android)) built to replace digging through WhatsApp chats, faded paper slips, and scattered PDFs whenever someone in the family visits a doctor.

I originally built it for my own family on free-tier infrastructure, then open-sourced it so anyone can spin up a private vault in under 15 minutes.

> [!IMPORTANT]
> **Medical Disclaimer:** VaultMed is a document filing system, not a clinical tool. Original PDFs and images remain the sole source of truth. It does not offer medical advice or infer medicine dosages or schedules.

---

## Screenshots

Real captures from the VaultMed Android companion app (built on the exact same Supabase backend and design system; all data shown is sample mock data):

<table>
  <tr>
    <td align="center" width="25%">
      <img src="https://raw.githubusercontent.com/Hurican9ja/VaultMed-Android/main/docs/screenshots/01_family_vault.png" alt="Family Vault" width="220" />
      <br /><sub><b>Family Vault</b><br />Every member in one pocket</sub>
    </td>
    <td align="center" width="25%">
      <img src="https://raw.githubusercontent.com/Hurican9ja/VaultMed-Android/main/docs/screenshots/02_ai_scan.png" alt="AI Report Scan" width="220" />
      <br /><sub><b>AI Auto-Fill</b><br />Dates, doctors &amp; labs read</sub>
    </td>
    <td align="center" width="25%">
      <img src="https://raw.githubusercontent.com/Hurican9ja/VaultMed-Android/main/docs/screenshots/03_privacy_modes.png" alt="3-Mode Privacy" width="220" />
      <br /><sub><b>3-Mode Privacy</b><br />Everyone, My Circle, Only Me</sub>
    </td>
    <td align="center" width="25%">
      <img src="https://raw.githubusercontent.com/Hurican9ja/VaultMed-Android/main/docs/screenshots/04_doctor_card.png" alt="Doctor Card & Lab Trends" width="220" />
      <br /><sub><b>Doctor Card</b><br />Meds, trends &amp; next visit</sub>
    </td>
  </tr>
</table>

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">

### Family & Privacy Spaces
- **Allowlist Auth:** Google OAuth or Email OTP. Uninvited accounts can submit a 1-tap access request with instant admin approval and optional **Web Push (VAPID)** alerts.
- **3 Clear Visibility Modes:** **Public** (all vault members), **Space** (only chosen members), and **Private** (*Only Me*), switchable per report or in bulk from your Profile page.
- **Accounts ↔ Health Cards:** Keep Account Profiles (`/profiles`) cleanly separated from patient Health Cards, with optional account linking (`0012`).

    </td>
    <td width="50%" valign="top">

### Capture, AI & Search
- **Smart Upload & Batch Mode:** Save multi-page visits as **One Report** or upload up to 15 files at once. Camera capture, drag-and-drop, clipboard paste, rotation, WebP/JPEG compression, and Android Web Share Target.
- **Optional AI Auto-Fill:** Server-proxied Google Gemini (`gemini-3.5-flash-lite`) via `/api/ai-extract` keeps keys off browsers, with daily free-tier quota tracking and a manual **Type Myself** fallback.
- **Synonym Search & Lab Trends:** Postgres full-text search (e.g., `sugar` → `HbA1c`, `FBS`, `Diabetes`), canonical lab sparklines, offline lab glossary, and citation-grounded **Ask AI**.

    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">

### Medicines & Doctor Visits
- **Medicines Tracker:** Brand name, ingredients, strength, form, status (**Taking Now** / **Stopped**), prescription links, live search, 1-tap **Share List**, and a **Morning / Afternoon / Night** pillbox routine.
- **Doctor Visit Mode:** High-contrast full-screen summary (`/members/:id/visit`) with conditions, active meds, and key labs — plus printable Health Cards and **Pin to Home**.
- **Sharing & Reminders:** Native OS share, expiring links (`1h`, `24h`, `7d`), auto-ZIP downloads (>3 files), and `.ics` follow-up calendar invites.

    </td>
    <td width="50%" valign="top">

### Offline-First & Polished UX
- **AES-GCM Encrypted Cache:** Offline snapshots, pinned PDFs/images, and queued offline uploads are encrypted in IndexedDB with a non-extractable per-user Web Crypto key.
- **43 Themes & Accessibility:** Zero-flash pre-paint theming, Google Fonts browser (54 fonts), WCAG 2.2 AA contrast, **Easy Reading Mode** (`A+` + `Atkinson Hyperlegible`), and `≥44px` touch targets.
- **Safety Nets:** 30-day **Recently Deleted** trash with undo, optional 4–6 digit **App Lock PIN**, JSON + full ZIP backups, and built-in **Help & Simple Guide** (`/help`).

    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients (Shared Design System)"]
    Web["Web / Desktop / PWA\n(React 19 · Vite · Workbox)"]
    Android["Android App\n(Kotlin · Compose · Widgets)"]
  end

  subgraph Edge["Serverless Functions (Optional)"]
    AI["/api/ai-extract\nGemini 3.5 Flash-Lite"]
    Notify["/api/notify-access-request\nWeb Push · Resend"]
  end

  subgraph Backend["Supabase Free ($0/mo)"]
    Auth["Auth (Google OAuth / OTP)"]
    DB["Postgres + FTS + RLS\n(0001–0012 Migrations)"]
    Storage["Private Storage Bucket\n(Signed URLs Only)"]
  end

  Web --> Auth
  Web --> DB
  Web --> Storage
  Web -.-> AI
  Web -.-> Notify
  Android --> Auth
  Android --> DB
  Android --> Storage
```

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the full database schema, RLS model, and data flows.

---

## Tech Stack ($0/month)

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Motion |
| PWA & Offline | `vite-plugin-pwa` (Workbox `injectManifest`), IndexedDB (`idb-keyval`), Web Crypto API |
| Backend & Auth | Supabase Free (Postgres, FTS, RLS, Auth, Private Storage) |
| Hosting | Vercel Free (recommended) or Netlify Free |
| Optional AI | Google Gemini (`gemini-3.5-flash-lite`) via private `/api/ai-extract` proxy |
| Optional Alerts | Web Push (`web-push` / VAPID) + optional Resend Free (100 emails/day) |

---

## Self-Hosting Guide

### 1. Clone & Install

```bash
git clone https://github.com/YOUR_USERNAME/VaultMed.git
cd VaultMed
npm install
```

### 2. Set Up Supabase

1. Create a free project at [supabase.com](https://supabase.com) in a region near your family.
2. Open **SQL Editor** and run all **12 migrations** in strict order:

<details>
<summary><b>View migration list (<code>0001</code> – <code>0012</code>)</b></summary>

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

</details>

3. Promote your first admin account (lowercase email):

```sql
insert into public.allowed_emails (email, label, role)
values ('your.email@gmail.com', 'Admin', 'admin')
on conflict (email) do update
  set role = 'admin',
      label = coalesce(public.allowed_emails.label, 'Admin');
```

4. Copy your **Project URL** and **Publishable / Anon Key** from **Project Settings → API**. Never put the `service_role` key in client code.

### 3. Configure Auth

In **Supabase → Authentication**:
- **URL Configuration:** Add `http://localhost:5173` and your deployed HTTPS domain to **Site URL** and **Redirect URLs**.
- **Google Provider:** Create a Web OAuth 2.0 Client in Google Cloud Console, paste Supabase's callback URL into **Authorized redirect URIs**, and enter Client ID / Secret in Supabase.
- **Email Provider:** Enabled by default. Keep **Confirm email** ON and **Anonymous sign-ins** OFF.
- **Sessions:** Keep **Time-box user sessions** and **Inactivity timeout** disabled so family devices stay signed in.

Full walkthrough: [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

### 4. Deploy (Vercel or Netlify)

Import your fork into **Vercel** (recommended, free Hobby tier) or **Netlify**:

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Config included:** [`vercel.json`](vercel.json) · [`netlify.toml`](netlify.toml)

| Variable | Required | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | **Yes** | Supabase Project URL |
| `VITE_SUPABASE_ANON_KEY` | **Yes** | Supabase Publishable / Anon Key |
| `GEMINI_API_KEY` | Optional | Server-only secret for `/api/ai-extract` AI auto-fill |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite` |
| `VITE_VAPID_PUBLIC_KEY` | Optional | Public key for Web Push access-request alerts |
| `VAPID_PRIVATE_KEY` | Optional | Server-only secret for Web Push |
| `VAPID_SUBJECT` | Optional | e.g. `mailto:admin@example.com` |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | Server-only secret for `/api/notify-access-request` |
| `RESEND_API_KEY` / `ADMIN_NOTIFY_EMAIL` | Optional | Email alerts via Resend Free (100/day) |

> [!TIP]
> **Prevent Supabase Free Auto-Pause:** Free projects pause after 7 days of inactivity. Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` to your repo's GitHub Secrets to activate `.github/workflows/keep-supabase-awake.yml` (pings `/auth/v1/health` every 5 days without reading any tables).

### 5. Install as a PWA

- **Android (Chrome):** Tap **Install App** (or menu → **Add to Home screen**) to unlock WhatsApp Share Target and app shortcuts.
- **iPhone / iPad (Safari):** Tap **Share → Add to Home Screen** (enables Web Push on iOS 16.4+).
- **Desktop (Chrome / Edge):** Click the install icon in the address bar.

---

## Android Companion App

Want a native app with **4 theme-synced home-screen widgets**, **biometric App Lock**, a **5-slot floating pill nav bar**, and **optional GitHub Releases self-updates**?

- **Source & Build Guide:** [`Hurican9ja/VaultMed-Android`](https://github.com/Hurican9ja/VaultMed-Android)
- **Signed APK Releases:** [`Hurican9ja/VaultMed-Releases`](https://github.com/Hurican9ja/VaultMed-Releases)

---

## Security & Privacy

- **Non-Public Storage:** Files live in a private Supabase bucket and load strictly via short-lived signed URLs enforced by Postgres Storage RLS.
- **Row Level Security:** Every table restricts access `TO authenticated` using `SECURITY DEFINER` helpers isolated in a non-exposed `private` schema (`set search_path = ''`).
- **Encrypted Offline Cache:** AES-GCM 256-bit encryption with a non-extractable per-user `CryptoKey`. Signing out or losing access wipes local ciphertext and keys.
- **App Lock PIN:** Optional salted PBKDF2-SHA256 (`150,000` iterations) with 5-attempt cooldown and configurable auto-lock (`1m`, `5m`, `15m`, `60m`).
- **Admin Safeguards:** Database triggers block deleting or demoting the last remaining admin and prevent declined access requests from resetting themselves.
- **AI Free-Tier Note:** Google Gemini's free tier may review submitted images to improve models. Redact sensitive identifiers, switch to **Type Myself**, or attach a billed API key if needed.

---

## Local Development

```bash
cp .env.example .env   # add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm install
npm run dev            # http://localhost:5173
npm run typecheck      # TypeScript checks
npm test               # Vitest unit tests
npm run build          # Production bundle + service worker
```

---

## License

Released under the [MIT License](LICENSE). Built with care for families managing their own health records.
