---
name: VaultMed Design System
version: 3.0.0
description: Warm, high-contrast, elder-friendly private family health vault — Care Pocket Heart identity with Morning Lagoon (Day) and Clear Night (Dark) palettes.
colors:
  primary: "#0F6D7C"
  accent-lagoon: "#158A9C"
  accent-soft: "#E4F4F7"
  accent-coral: "#F06B60"
  accent-coral-ink: "#C93B32"
  accent-coral-soft: "#FFF0EE"
  canvas-light: "#F2F7F8"
  surface-light: "#FFFFFF"
  subtle-light: "#E8F0F2"
  border-light: "#D0E1E5"
  border-strong-light: "#AEC7CE"
  text-light: "#102B31"
  text-secondary-light: "#2E4D54"
  text-muted-light: "#4E6F76"
  canvas-dark: "#111518"
  surface-dark: "#1A2024"
  subtle-dark: "#232B30"
  border-dark: "#2C363C"
  text-dark: "#F4F6F7"
  text-muted-dark: "#A9B4BA"
  accent-dark: "#3CC2D4"
  on-accent-dark: "#0B1A1E"
  icon-dark-tile: "#1A9FB4"
  status-normal: "#166534"
  status-normal-bg: "#DCFCE7"
  status-watch: "#9A5B06"
  status-watch-bg: "#FEF3C7"
  status-alert: "#C93B32"
  status-alert-bg: "#FFF0EE"
typography:
  title:
    fontFamily: '"Nunito", ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif'
    fontSize: "1.75rem"
    lineHeight: "1.2"
    fontWeight: 700
    letterSpacing: "-0.02em"
  headline:
    fontFamily: '"Nunito", ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif'
    fontSize: "1.25rem"
    lineHeight: "1.25"
    fontWeight: 700
    letterSpacing: "-0.015em"
  card-title:
    fontFamily: '"Figtree", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "1rem"
    lineHeight: "1.35"
    fontWeight: 600
    letterSpacing: "-0.01em"
  body:
    fontFamily: '"Figtree", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "0.875rem"
    lineHeight: "1.5"
    fontWeight: 400
  caption:
    fontFamily: '"Figtree", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    fontSize: "0.75rem"
    lineHeight: "1.4"
    fontWeight: 500
    letterSpacing: "0.01em"
spacing:
  unit: "8px"
  micro-1: "4px"
  base: "8px"
  micro-2: "12px"
  section: "16px"
  group: "24px"
  major: "32px"
rounded:
  control: "14px"
  card: "20px"
  sheet: "28px"
  pill: "9999px"
motion:
  duration-fast: "140ms"
  duration-base: "220ms"
  duration-slow: "320ms"
  ease-out: "cubic-bezier(0.22, 1, 0.36, 1)"
  spring-snappy: "stiffness 460, damping 36, mass 0.85"
  spring-tab: "stiffness 520, damping 38, mass 0.72"
  spring-sheet: "stiffness 380, damping 34, mass 0.95"
---

# VaultMed Design System Rationale

VaultMed is a private, multi-generational family health vault across **Web PWA** and **Native Android (Kotlin + Jetpack Compose)**. The word *Vault* promises safety; the visual system carries **warmth, family closeness, and unmistakable medical clarity** — zero shields, zero padlocks, zero security-agency coldness.

## Brand Identity — Care Pocket Heart (v5)
- **Master Mark (`public/mark.svg`):** Pure single-color `32×32` geometric folder silhouette with a negative-space heart opening — crisp down to `16 px`.
- **App Icon & Favicon (`public/favicon.svg`):** Morning Lagoon `#158A9C` (lifted to `#1A9FB4` in dark tabs so it never disappears), pure `#FFFFFF` folder pocket, and Coral Heart `#F06B60` (`#FF786B` in dark tabs).

## Verified Contrast & Accessibility
- **Day Mode:** `#102B31` on `#FFFFFF` = **14.87:1** · `#4E6F76` on `#FFFFFF` = **5.44:1** · `#FFFFFF` on `#0F6D7C` (`primary`) = **6.00:1**. *(Do not put small white text on `#158A9C` (`4.08:1`) or `#F06B60` (`3.01:1`).)*
- **Clear Night Mode (Zero Cyan Glare):** Neutral slate `#111518` canvas / `#1A2024` cards with `#F4F6F7` ink (**15.18:1**) and `#A9B4BA` muted (**7.78:1**). Primary `#3CC2D4` with `#0B1A1E` text (**8.35:1**).
- **Minimum floor:** `12px` text, `44×44px` touch targets, `tabular-nums` on every lab value/date/dosage, colorblind-safe icon + text status cues.
- **Solid opaque chrome:** Top bars and bottom navigation stay 100% solid opaque across mobile WebViews and Android.
