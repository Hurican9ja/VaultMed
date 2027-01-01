# Supabase Setup Guide

This guide covers configuring a free-tier ($0/month, no credit card required) Supabase backend for VaultMed.

## 1. Create a Supabase Project
1. Create a new **Free** project at [supabase.com](https://supabase.com).
2. Select a region closest to the intended users (for example, `ap-south-1` for India).
3. From **Project Settings → API**, copy:
   - **Project URL**
   - **Publishable / Anon Key**
   
   Never place the `service_role` or secret key in frontend environment variables.

## 2. Run SQL Migrations
Open **SQL Editor** in the Supabase dashboard and execute each file in order:

1. [`supabase/migrations/0001_phase1_init.sql`](supabase/migrations/0001_phase1_init.sql) — Creates `allowed_emails`, `members`, `documents`, full-text search indexes, the private `medical-docs` Storage bucket, and RLS policies.
2. [`supabase/migrations/0002_phase2_medicines.sql`](supabase/migrations/0002_phase2_medicines.sql) — Creates the `medicines` table and RLS policies.
3. [`supabase/migrations/0003_phase3_enrichment.sql`](supabase/migrations/0003_phase3_enrichment.sql) — Adds `lab_values`, `follow_up_date`, `ai_summary`, `file_hashes`, `search_documents_v2`, and `search_medicines`.
4. [`supabase/migrations/0004_admin_and_trash.sql`](supabase/migrations/0004_admin_and_trash.sql) — Adds admin roles (`private.is_admin_user()`), last-admin deletion protection, and 30-day soft-delete Trash (`deleted_at`).
5. [`supabase/migrations/0005_access_requests.sql`](supabase/migrations/0005_access_requests.sql) — Adds `access_requests` for verified self-service onboarding.
6. [`supabase/migrations/0006_push_notifications.sql`](supabase/migrations/0006_push_notifications.sql) — Adds `admin_push_subscriptions` with admin-only RLS for optional Web Push alerts when someone requests access.
7. [`supabase/migrations/0007_private_spaces.sql`](supabase/migrations/0007_private_spaces.sql) — Adds privacy-focused family spaces (`spaces`, `space_members`, `allowed_emails.can_create_space`), per-document sharing (`documents.shared_with_emails`), strict database & Storage RLS policies, and `list_family_directory()`.
8. [`supabase/migrations/0008_account_display_names.sql`](supabase/migrations/0008_account_display_names.sql) — Adds `public.update_my_display_name()` so every family member can save their own full name for sharing pickers and the Members list.
9. [`supabase/migrations/0009_fix_spaces_rls_and_rpc.sql`](supabase/migrations/0009_fix_spaces_rls_and_rpc.sql) — Reads authoritative email from `auth.users` inside `private.current_user_email()` and adds atomic `public.create_private_space()` RPC.
10. [`supabase/migrations/0010_account_profiles.sql`](supabase/migrations/0010_account_profiles.sql) — Adds `public.account_profiles` (display name, bio, avatar, `show_uploads_on_profile` defaulting `true`), owner-scoped avatar Storage policies, `list_account_profiles()`, and RLS-enforced `list_profile_documents()`.
11. [`supabase/migrations/0011_three_mode_spaces.sql`](supabase/migrations/0011_three_mode_spaces.sql) — Simplifies Family Spaces into 3 upload modes (`public` / `space` / `private`) with `documents.visibility`, `account_profiles.default_visibility`, `personal_space_id`, `private.can_access_document_v2()`, and atomic `set_my_upload_mode()` and `set_documents_visibility()` RPCs.
12. [`supabase/migrations/0012_link_accounts_to_members.sql`](supabase/migrations/0012_link_accounts_to_members.sql) — Adds optional 1:1 Health Profile ↔ Account linking (`members.linked_user_id`, `link_requested_by`, `link_requested_at`), plus admin approval (`approve_member_link`), 1-tap linking (`admin_link_account_to_member`), self-service requests (`request_member_link`), and atomic duplicate profile merging (`merge_duplicate_members`).

After running `0011_three_mode_spaces.sql`, all users share a single unified Vault timeline with zero space switching. From **Settings → Spaces & Family → Members**, admins can toggle **Own space: ON/OFF** for accounts allowed to use **Space** mode; any user can pick **Public** (default) or **Private** (only me). Individual or bulk document visibility overrides live directly on each user's **Profile** page.

Insert the initial admin account using a lowercase email address:

```sql
insert into public.allowed_emails (email, label, role)
values ('your.email@gmail.com', 'Admin', 'admin')
on conflict (email) do update
  set role = 'admin',
      label = coalesce(public.allowed_emails.label, 'Admin');
```

After signing in as admin, additional family members can be added, approved, or removed directly inside **Settings → Who Can Use VaultMed**.

Any email not present in `allowed_emails` is blocked by Postgres Row Level Security and Storage policies and sees the **Request Access** screen instead of application data.

## 3. Configure Authentication
Open **Authentication → URL Configuration**:
- Set **Site URL** to the deployed HTTPS origin (for example, `https://your-site.netlify.app`).
- Add both of the following to **Redirect URLs**:
  - `http://localhost:5173`
  - `https://your-site.netlify.app`

Open **Authentication → Providers**:
- **Email:** Enabled by default. Keep **Confirm email** turned on.
- **Google (recommended):**
  1. Create an **OAuth 2.0 Web Client** in [Google Cloud Console](https://console.cloud.google.com/).
  2. Copy the **Callback URL** from Supabase (**Authentication → Providers → Google**) into Google Cloud's **Authorized redirect URIs**.
  3. Paste the **Client ID** and **Client Secret** into Supabase and enable the provider.
- **Anonymous sign-ins:** Keep disabled.

## 4. Configure Local Environment
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Set the required values:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
```

## 5. Deploy to Static Hosting
Deploy the repository to **Vercel (recommended, free Hobby tier)** or **Netlify**:

- **Build command:** `npm run build`
- **Publish / Output directory:** `dist`
- **Required environment variables:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`

SPA route fallback and cache headers are configured in [`vercel.json`](vercel.json) (Vercel) and [`netlify.toml`](netlify.toml) + `public/_redirects` (Netlify). Both platforms expose the serverless notification handler at `/api/notify-access-request`.

### Optional Hosting Environment Variables
- `GEMINI_API_KEY` — Google Gemini API key (**server-side only**, mark as secret). Automatically turns **Auto-Fill with AI** ON for every approved family member via `/api/ai-extract` without exposing the key in browser JavaScript.
- `GEMINI_MODEL` — Optional model override (defaults to `gemini-3.5-flash-lite`).
- `RESEND_API_KEY` — [Resend](https://resend.com) API key (free tier: 100 emails/day) to enable email alerts for new access requests.
- `ADMIN_NOTIFY_EMAIL` — Destination email address for access-request alerts.
- `RESEND_FROM_EMAIL` — Sender address override (defaults to `VaultMed <onboarding@resend.dev>`).

### Optional Admin PWA Push Notifications ($0 Web Push / VAPID)
To receive instant phone or desktop notifications when a family member taps **Request Access** (requires migration `0006_push_notifications.sql`):

1. Generate a one-time VAPID keypair locally:
   ```bash
   node -e "import('web-push').then(m => console.log(m.generateVAPIDKeys()))"
   ```
2. Add these environment variables in **Vercel → Settings → Environment Variables** (or **Netlify → Site configuration → Environment variables**):
   - `VITE_VAPID_PUBLIC_KEY` — Generated public key (safe for frontend builds).
   - `VAPID_PRIVATE_KEY` — Generated private key (**server-side only**, mark as secret).
   - `VAPID_SUBJECT` — Contact URI such as `mailto:admin@example.com`.
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase `service_role` key from **Project Settings → API** (**server-side only**, mark as secret; never use a `VITE_` prefix).
3. Redeploy, open **Settings → Who Can Use VaultMed → Access Request Alerts**, tap **Turn On Alerts**, and tap **Send Test Alert**. On iPhone and iPad (iOS 16.4+), install VaultMed to the Home Screen first (**Share → Add to Home Screen**).

## 6. Keep-Alive Workflow (Prevent 7-Day Pause)
Supabase Free projects pause after 7 days of inactivity. In GitHub, open **Settings → Secrets and variables → Actions** and add:

- `SUPABASE_URL` — `https://your-project-ref.supabase.co`
- `SUPABASE_ANON_KEY` — Publishable / Anon Key

The scheduled workflow in [`.github/workflows/keep-supabase-awake.yml`](.github/workflows/keep-supabase-awake.yml) sends a lightweight GET request to `/auth/v1/health` every 5 days without reading or modifying database records.
