# VaultMed Architecture

Technical overview of the VaultMed client application, database schema, security model, and offline storage strategy.

## Design Principles

- **Source of Truth:** Original uploaded PDFs and compressed images are always authoritative. Extracted metadata, summaries, and medicine tags are indexing aids only.
- **Deterministic Search:** Structured columns, generated `tsvector` indexes, trigram similarity, and synonym groups provide predictable retrieval without vector-only RAG hallucinations.
- **Conservative Medicine Handling:** Historical prescriptions store medicine names only with `printed` vs `handwritten` source markers. Active medicine records use printed pack photos and require manual user selection for timing pills.
- **Privacy & Security by Default:** Private spaces, per-document visibility, RLS-enforced Storage policies, non-extractable AES-GCM offline encryption, and automatic sign-out cache wiping.
- **Zero-Cost Operation:** Built exclusively on free tiers (Supabase Free, Vercel/Netlify Free, Gemini free tier proxy, free Web Push / VAPID, optional Resend Free email hook).

---

## Database Schema (Supabase Postgres)

| Table | Purpose |
|---|---|
| `public.allowed_emails` | Allowlist of emails permitted to access the vault, with `role` (`'admin' \| 'member'`) and `can_create_space` boolean. |
| `public.account_profiles` | Self-editable personal profile data (`display_name`, `bio`, `avatar_path`, `avatar_url`, `show_uploads_on_profile` defaulting `true`, `default_visibility`, `personal_space_id`), isolated from admin-only `allowed_emails`. |
| `public.access_requests` | Verified sign-ins awaiting admin approval (`'pending' \| 'approved' \| 'declined'`), keyed by lowercase email. |
| `public.admin_push_subscriptions` | Admin Web Push (VAPID) endpoint subscriptions for instant access-request alerts. |
| `public.spaces` | Default `Family Vault` space plus user-owned private spaces (`owner_id`, `owner_email`, `is_default`). |
| `public.space_members` | Per-space membership (`viewer` / `editor`) controlling who can view or upload inside a private space. |
| `public.members` | Family member profiles with `aliases[]`, `conditions[]`, `notes`, and `space_id`. Updates automatically refresh linked `documents.search_text`. |
| `public.documents` | Medical records with type, date, doctor, clinic, location, tags, optional `lab_values`, `follow_up_date`, `ai_summary`, `file_hashes`, `files[]`, `space_id`, `visibility` (`'public' \| 'space' \| 'private'`), `shared_with_emails`, generated `search_tsv`, and soft-delete `deleted_at`. |
| `public.medicines` | Active and stopped medicines with `brand_name`, `generic_salt`, `strength`, `form`, manual `timing[]`, `food_note`, `strip_photo_path`, optional `source_doc_id`, `space_id`, and soft-delete `deleted_at`. |

### RPCs
- `public.search_documents(...)` (`SECURITY INVOKER`) — Tokenized FTS + substring fallback filtering out `deleted_at is not null` and automatically respecting Space / document sharing RLS.
- `public.search_documents_v2(...)` (`SECURITY INVOKER`) — Synonym-group aware search (`AND` across groups, `OR` inside each group) returning enrichment columns.
- `public.search_medicines(...)` (`SECURITY INVOKER`) — Searches medicine fields alongside linked member names and aliases.
- `public.list_family_directory()` (`SECURITY DEFINER`) — Returns allowlisted email + label pairs to allowed users for private-space and per-document sharing pickers.
- `public.create_private_space(p_name, p_shared_emails)` (`SECURITY DEFINER`) — Atomically creates a private space and shares it with selected accounts in one transaction.
- `public.update_my_display_name(p_name)` (`SECURITY DEFINER`) — Lets any allowed account update only its own display name in `allowed_emails.label` and `account_profiles`.
- `public.list_account_profiles()` (`SECURITY DEFINER`) — Joins `allowed_emails`, `auth.users`, and `account_profiles` for the searchable Accounts directory.
- `public.list_profile_documents(p_target_user_id)` (`SECURITY DEFINER`) — Returns a user's uploaded documents strictly enforcing `can_access_document_v2(...)`, `deleted_at is null`, and `show_uploads_on_profile`.
- `public.set_my_upload_mode(p_mode, p_space_members, p_apply_existing)` (`SECURITY DEFINER`) — Atomically updates the caller's default upload mode (`public` / `space` / `private`), creates or reuses their single personal space and syncs `space_members`, and optionally updates all existing caller-owned non-trashed documents.
- `public.set_documents_visibility(p_doc_ids, p_visibility)` (`SECURITY DEFINER`) — Single or bulk visibility override (`public` / `space` / `private`) strictly scoped to caller-owned documents.

---

## Security & RLS Architecture

- All tables in `public` enable Row Level Security with explicit grants to `authenticated` only (zero `anon` access).
- Policies use `TO authenticated` (never deprecated `auth.role()`).
- Privileged checks live in the non-exposed `private` schema as `SECURITY DEFINER` SQL functions with `set search_path = ''`:
  - `private.current_user_email()` — Normalized email read authoritatively from `auth.users` (with JWT fallback).
  - `private.is_allowed_user()` — Non-anonymous, email-confirmed user present in `public.allowed_emails`.
  - `private.is_admin_user()` — Same checks plus `role = 'admin'`.
  - `private.is_verified_authenticated_user()` — Non-anonymous, email-confirmed user (used solely for `access_requests` self-submission).
  - `private.can_create_space()`, `private.is_space_owner(...)`, `private.can_access_space(...)`, `private.can_edit_space(...)`, `private.can_access_document(...)`, `private.can_access_document_v2(...)`, `private.can_access_storage_object(...)` — Enforce 3-mode document visibility (`public` / `space` / `private`) and personal space membership across both Postgres rows and Storage objects (`medical-docs`, plus owner-scoped `avatars/`).
- Trigger `trg_allowed_emails_keep_admin` prevents deleting or demoting the final admin row.
- Private Storage bucket `medical-docs` limits files to 15 MB and canonical MIME types (`application/pdf`, `image/webp`, `image/jpeg`, `image/png`).

---

## Serverless Endpoints

Both **Vercel** (`api/*.js`) and **Netlify** (`netlify/functions/*.mjs`) expose the same two server-side routes:
- `GET/POST /api/ai-extract` — Reports whether server-side `GEMINI_API_KEY` is configured and proxies extraction/Q&A requests to Google Gemini (default model `gemini-3.5-flash-lite`) without exposing the key to clients.
- `POST /api/notify-access-request` — Sends free Web Push (VAPID) notifications to subscribed admins and optional Resend email alerts when a family member taps **Request Access**.

---

## Offline, Security & PWA Architecture

- **Service Worker (`src/sw.ts`):** Built with Workbox `injectManifest`.
  - Precaches the application shell and static assets, auto-updating on new deploys.
  - Handles Android Web Share Target `POST /share-target`, staging shared files in IndexedDB before redirecting to `/upload?from=share`.
  - Handles Web Push `push` and `notificationclick` events.
  - Caches Google Fonts stylesheets (`StaleWhileRevalidate`) and font files (`CacheFirst`) for offline typography.
  - Excludes `/share-target`, `/api/`, and `/.netlify/` from SPA navigation fallback.
- **Persistent Session Handling (`authBoot.ts`, `AuthContext.tsx`):** Performs instant optimistic session boot and keeps returning users signed in across transient network glitches, phone wake races, and offline periods — signing out only on explicit sign-out or permanent auth rejection (`isPermanentAuthRejection`).
- **AES-GCM 256-bit Offline Storage (`offlineCrypto.ts`, `offlineCache.ts`):** Encrypts cached snapshots, pinned PDFs/images (`vaultmed-pinned-docs-v2:<userId>`), and metadata using a **non-extractable** per-user `CryptoKey` in IndexedDB. Automatically purges legacy plaintext v1 caches and wipes ciphertext + keys on sign-out, revocation, or user switch.
- **Encrypted Offline Upload Queue (`offlineUploadQueue.ts`, `OfflineQueueBanner.tsx`):** Queues metadata and encrypted binary files locally when saving offline or on transient network failure, auto-uploading when connectivity returns.
- **Optional App Lock PIN (`AppLockGate.tsx`, `offlineCrypto.ts`):** Salted PBKDF2-SHA256 (`150,000` iterations) with 5-attempt / 30s cooldown and visibility-based auto-lock timer.
- **Theme Boot:** An inline `<script>` in `index.html` applies the saved theme background, `dark` class, and `text-large` class before first paint to avoid flashing.

---

## Accessibility, Navigation & Performance

- **WCAG 2.2 AA Contrast:** Verified across all 43 themes (`onAccent` `5.17:1` dark fallback; `--vm-input-border` `≥3.0:1` across 43/43 themes).
- **Modal & Back Navigation:** Reusable `useFocusTrap` hook inside `ConfirmDialog` and `ShareModal`, destructive confirms defaulting focus to **Cancel**, and `useAppBack` / `useModalHistory` syncing modals and routes with browser/hardware back gestures.
- **Performance:** Route-level `React.lazy()` code splitting, separated `aiSettings.ts` / `aiExtractor.ts` bundles, dynamic `import('jszip')`, client-side canvas image resizing (max `1600px`, WebP with JPEG fallback), and concurrent uploads (`3`).
