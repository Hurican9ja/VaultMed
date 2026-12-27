# VaultMed Architecture

Technical overview of the VaultMed client application, database schema, security model, and offline storage strategy.

## Design Principles

- **Source of Truth:** Original uploaded PDFs and compressed images are always authoritative. Extracted metadata, summaries, and medicine tags are indexing aids only.
- **Deterministic Search:** Structured columns, generated `tsvector` indexes, trigram similarity, and synonym groups provide predictable retrieval without vector-only RAG hallucinations.
- **Conservative Medicine Handling:** Historical prescriptions store medicine names only with `printed` vs `handwritten` source markers. Active medicine records use printed pack photos and require manual user selection for timing pills.
- **Zero-Cost Operation:** Built exclusively on free tiers (Supabase Free, static HTTPS hosting, optional BYO Gemini key, optional Resend Free email hook).

---

## Database Schema (Supabase Postgres)

| Table | Purpose |
|---|---|
| `public.allowed_emails` | Allowlist of emails permitted to access the vault, with `role` (`'admin' \| 'member'`). |
| `public.access_requests` | Verified sign-ins awaiting admin approval (`'pending' \| 'approved' \| 'declined'`), keyed by lowercase email. |
| `public.members` | Family member profiles with `aliases[]`, `conditions[]`, and notes. Updates automatically refresh linked `documents.search_text`. |
| `public.documents` | Medical records with type, date, doctor, clinic, location, tags, optional `lab_values`, `follow_up_date`, `ai_summary`, `file_hashes`, `files[]`, generated `search_tsv`, and soft-delete `deleted_at`. |
| `public.medicines` | Active and stopped medicines with `brand_name`, `generic_salt`, `strength`, `form`, manual `timing[]`, `food_note`, `strip_photo_path`, optional `source_doc_id`, and soft-delete `deleted_at`. |

### Search RPCs (`SECURITY INVOKER`)
- `public.search_documents(...)` — Tokenized FTS + substring fallback filtering out `deleted_at is not null`.
- `public.search_documents_v2(...)` — Synonym-group aware search (`AND` across groups, `OR` inside each group) returning enrichment columns.
- `public.search_medicines(...)` — Searches medicine fields alongside linked member names and aliases.

---

## Security & RLS Architecture

- All tables in `public` enable Row Level Security with explicit grants to `authenticated` only (zero `anon` access).
- Policies use `TO authenticated` (never deprecated `auth.role()`).
- Privileged checks live in the non-exposed `private` schema as `SECURITY DEFINER` SQL functions with `set search_path = ''`:
  - `private.is_allowed_user()` — Non-anonymous, email-confirmed user present in `public.allowed_emails`.
  - `private.is_admin_user()` — Same checks plus `role = 'admin'`.
  - `private.is_verified_authenticated_user()` — Non-anonymous, email-confirmed user (used solely for `access_requests` self-submission).
- Trigger `trg_allowed_emails_keep_admin` prevents deleting or demoting the final admin row.
- Private Storage bucket `medical-docs` limits files to 15 MB and canonical MIME types (`application/pdf`, `image/webp`, `image/jpeg`, `image/png`).

---

## Offline & PWA Architecture

- **Service Worker (`src/sw.ts`):** Built with Workbox `injectManifest`.
  - Precaches the application shell and static assets.
  - Handles Android Web Share Target `POST /share-target`, staging shared files in IndexedDB before redirecting to `/upload?from=share`.
  - Caches Google Fonts stylesheets (`StaleWhileRevalidate`) and font files (`CacheFirst`) for offline typography.
  - Excludes `/share-target`, `/api/`, and `/.netlify/` from SPA navigation fallback.
- **Data Cache (`VaultCacheContext` + `offlineCache.ts`):** Stores family profiles, medicines, and the latest 40 reports in IndexedDB for instant startup and offline browsing.
- **Pinned Offline Files:** Individual document files can be stored in the browser Cache API (`vaultmed-pinned-docs-v1`) and served locally via Blob URLs.
- **Theme Boot:** An inline `<script>` in `index.html` applies the saved theme background, `dark` class, and `text-large` class before first paint to avoid flashing.

---

## Bundle & Performance Strategy

- Route-level `React.lazy()` code splitting for secondary pages (`Upload`, `Medicines`, `DocumentDetail`, `Members`, `MemberDetail`, `Trash`, `Help`, `Settings`).
- Lightweight `aiSettings.ts` separated from `aiExtractor.ts` so `zod` validation and extraction parsers load only when needed.
- Dynamic `import('jszip')` on bulk downloads and full ZIP backups.
- Client-side canvas image resizing (max `1600px` edge, WebP with JPEG fallback) and concurrent uploads (concurrency `3`).
