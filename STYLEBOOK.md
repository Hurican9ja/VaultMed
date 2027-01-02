# VaultMed Stylebook (Locked Scales & Component Rules)

This document locks the visual scales and one-component-per-job rules used across VaultMed so future edits stay cohesive.

## 1. Typography (4 Core Styles)
- **Title** (`text-xl sm:text-2xl font-bold`, `text-wrap: balance`, `-0.02em` tracking) — One per page inside `PageHeader`.
- **Headline** (`text-base font-semibold`, `text-wrap: balance`) — Card and section headers.
- **Body** (`text-sm leading-relaxed`, `text-wrap: pretty`) — Primary prose and form inputs (`16px` on mobile to prevent iOS zoom).
- **Caption** (`text-xs font-medium leading-snug`) — Metadata, tags, timestamps, helper text. **Floor: `12px`** (avoid `text-[10px]` / `text-[11px]` on new/refactored UI).
- Use `tabular-nums` on every date, count, file size, lab value, and storage meter.

## 2. Spacing & Touch Targets
- Primary layout rhythm: **8pt grid** (`8, 16, 24, 32` -> `gap-2`, `gap-4`, `gap-6`, `gap-8`, `p-4`, `p-6`).
- Allowed micro-gaps inside compact controls: `4px` (`gap-1`) and `12px` (`gap-3`).
- Minimum touch target: **`44×44px` (`min-h-11 min-w-11`)** on mobile and primary interactive controls.
- Labels, buttons, tabs, and chips must **never wrap awkwardly** (`whitespace-nowrap shrink-0`). Overflow scrolls cleanly horizontally with hidden scrollbars.

## 3. Corner Radii (Concentric)
- **Control (`rounded-xl`, `12px`)** — Buttons, inputs, selects, segmented pills, icon tiles.
- **Card (`rounded-[20px]`, `20px`)** — Content cards, banners, panels, toasts (aligned with `DESIGN.md`).
- **Sheet / Modal (`rounded-3xl`, `24px`)** — Mobile bottom sheets, Account Sheet, Login card.
- **Pill (`rounded-full`)** — Avatars, status dots, filter chips.

## 4. Elevation (3 Levels)
- **Flat** — Inline rows, dividers, subtle inset wells (`bg-subtle`).
- **Raised** — Primary cards using `border` + `--vm-card-shadow` (quiet top rim in dark mode).
- **Floating** — Sticky search bar, mobile bottom nav, Account Sheet, modals, toasts (`backdrop-blur-md` frosted chrome allowed **only** on this layer).

## 5. Icons
- Single family: **`lucide-react`** (`strokeWidth={1.75}` default, `2` for emphasis icons inside pills).
- Always optically centered inside flex containers (`inline-flex items-center`, `shrink-0`, `aria-hidden="true"` when paired with text).
- No emojis or raw Unicode check/arrow glyphs (`✓`, `↑`, `↓`) for UI status indicators.

## 6. Motion (`src/lib/motion.ts`)
- Unified durations: `120ms` (press/micro), `200ms` (fade/hover/panel), `300ms` (sheet/modal).
- Curves: `EASE_OUT = [0.22, 1, 0.36, 1]`, `SPRING_SNAPPY` (tabs/segmented controls), `SPRING_SHEET` (bottom sheets/modals).
- Use `transition-colors` / `transition-transform` / `transition-opacity` — **avoid `transition-all`**.
- Respect `prefers-reduced-motion: reduce` globally via `<MotionConfig reducedMotion="user">` and CSS media query.

## 7. One Component Per Job (`src/components/ui/`)
| Job | Component |
| --- | --- |
| Primary / Secondary / Danger / Ghost button | `Button` |
| Page title + subtitle + primary CTA | `PageHeader` |
| Elevated surface container | `Card` |
| Status tag / lab value pill | `Badge`, `LabValuePill` |
| Tab / mode switcher with sliding indicator | `SegmentedControl` |
| Modal & mobile bottom sheet | `SheetModal` |
| Empty / zero-results state | `EmptyState` |
