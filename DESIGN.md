---
name: VaultMed Design System
version: 4.0.0
description: Unified Care Pocket Heart design system across Android, Web, PC & PWA — Android v1.3.16 is the single source of truth.
colors:
  primary: "#0F6D7C"
  accent-lagoon: "#158A9C"
  accent-soft: "#E3F2F5"
  accent-coral: "#F06B60"
  accent-coral-ink: "#C93B32"
  accent-coral-soft: "#FFF0EE"
  canvas-light: "#F3F7F8"
  surface-light: "#FFFFFF"
  subtle-light: "#E9F1F3"
  border-light: "#D5E2E5"
  border-strong-light: "#B4C9CE"
  text-light: "#102B31"
  text-secondary-light: "#335158"
  text-muted-light: "#567379"
  canvas-dark: "#0F1214"
  surface-dark: "#171C1F"
  subtle-dark: "#20272B"
  border-dark: "#262F34"
  text-dark: "#F2F5F7"
  text-secondary-dark: "#CED6DA"
  text-muted-dark: "#95A3AA"
  accent-dark: "#2EB0C2"
  on-accent-dark: "#081619"
  icon-dark-tile: "#1A9FB4"
  status-normal: "#15693A"
  status-normal-bg: "#E3F7EC"
  status-watch: "#9A5B06"
  status-watch-bg: "#FEF4DC"
  status-alert: "#C93B32"
  status-alert-bg: "#FFF0EE"
typography:
  title:
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "1.625rem"
    lineHeight: "1.23"
    fontWeight: 700
    letterSpacing: "-0.02em"
  headline:
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "1.25rem"
    lineHeight: "1.3"
    fontWeight: 700
    letterSpacing: "-0.015em"
  card-title:
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "0.9375rem"
    lineHeight: "1.4"
    fontWeight: 600
    letterSpacing: "-0.01em"
  body:
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "0.875rem"
    lineHeight: "1.45"
    fontWeight: 400
  caption:
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "0.75rem"
    lineHeight: "1.35"
    fontWeight: 500
    letterSpacing: "0.008em"
spacing:
  unit: "8px"
  micro-1: "4px"
  base: "8px"
  micro-2: "12px"
  section: "16px"
  group: "24px"
rounded:
  control: "12px"
  card: "20px"
  sheet: "24px"
  pill: "999px"
motion:
  duration-fast: "140ms"
  duration-base: "220ms"
  duration-slow: "320ms"
  ease-out: "cubic-bezier(0.22, 1, 0.36, 1)"
  spring-snappy: "stiffness 460, damping 36, mass 0.85"
  spring-tab: "stiffness 520, damping 38, mass 0.72"
  spring-sheet: "stiffness 380, damping 34, mass 0.95"
---

# VaultMed Unified Design System (v4.0 — Android Base)

**Android `v1.3.16` is the single source of truth** across Native Android, Mobile PWA, and Desktop Web. Warm, calm, multi-generational medical vault — zero security-agency coldness, zero purple/lavender default tints.

## Core Vocabulary (3 Clear Concepts)
- **Health Profile** *(Patient)* — Whose medical record is this? (Works with or without an email.)
- **Account** *(Sign-in)* — Who can sign into VaultMed?
- **Sharing Mode** *(Visibility)* — **Everyone** · **My Circle** · **Only Me**.

## Locked Scales & Chrome
- **Spacing (`VaultSpace`):** `4 / 8 / 12 / 16 / 24` only. Screen margin: `16px`. Bento grid gap: `12px` both axes.
- **Corner Radii (`VaultRadius`):** `12px` (controls/inputs/tiles) · `20px` (cards) · `24px` (bottom sheets/dialogs) · `999px` (pills).
- **Button Heights:** `48px` standard · `52px` primary auth/upload CTA.
- **Floating Pill Navigation:** Detached 4-tab pill (`Home` Bento grid · `Stats` bars · `Family` silhouettes · `Settings` sliders) with single sliding active capsule + detached tonal Lagoon **`+`** button. Borderless top with solid status/header backdrop fading cleanly over `18px`.
- **Condition Chips:** Calm neutral mist pills on Family & Doctor Cards (save amber/coral icons strictly for out-of-range lab flags).
- **Typography & Accessibility:** `Plus Jakarta Sans` everywhere, hard `12px` floor, `tabular-nums` (`tnum`) on every number/date/dosage/OTP, `>=48px` touch targets, `0` hardcoded colors outside theme tokens.

## Low-End Tiering & Motion Budget
- Every heavy effect (blur icon swap, circular theme reveal wipe, stagger entrance, parallax depth) gates on `perfTier === 'full'` and reduced-motion preferences.
- Desktop-only hover effects (safe triangle menus, instant tooltips, hover avatar fan-out) are gated behind `@media (hover: hover) and (pointer: fine)`.
