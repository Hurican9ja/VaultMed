---
name: VaultMed Design System
version: 2.0.0
description: Calm, high-contrast, elder-friendly private family health vault supporting 43 light, dark, and heritage themes.
tokens:
  color:
    light:
      canvas: "#f7f8fa"
      surface: "#ffffff"
      surface-elevated: "#ffffff"
      subtle: "#eef1f6"
      border: "#e2e6ee"
      border-strong: "#cbd2df"
      text: "#111827"
      text-secondary: "#374151"
      text-muted: "#5b6474"
      accent: "#2563eb"
      accent-hover: "#1d4ed8"
      on-accent: "#ffffff"
      success: "#065f46"
      warning: "#92400e"
      danger: "#be123c"
      info: "#075985"
    dark:
      canvas: "#0c0d10"
      surface: "#15171c"
      surface-elevated: "#1c1f26"
      subtle: "#1e2128"
      border: "#262a33"
      border-strong: "#353b48"
      text: "#f3f4f6"
      text-secondary: "#d1d5db"
      text-muted: "#9ca3af"
      accent: "#2563eb"
      accent-hover: "#1d4ed8"
      on-accent: "#ffffff"
      success: "#6ee7b7"
      warning: "#fcd34d"
      danger: "#fda4af"
      info: "#7dd3fc"
  typography:
    family: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    weights:
      regular: 400
      medium: 500
      semibold: 600
      bold: 700
    styles:
      title:
        size: "1.5rem"
        line-height: 1.25
        weight: 700
      headline:
        size: "1rem"
        line-height: 1.35
        weight: 600
      body:
        size: "0.875rem"
        line-height: 1.5
        weight: 400
      caption:
        size: "0.75rem"
        line-height: 1.4
        weight: 500
  radius:
    control: "12px"
    card: "16px"
    sheet: "24px"
    pill: "9999px"
  spacing:
    unit: "8px"
    micro-1: "4px"
    micro-2: "12px"
    base: "8px"
    section: "16px"
    group: "24px"
    major: "32px"
  touch-target:
    minimum: "44px"
  motion:
    duration-fast: "120ms"
    duration-base: "200ms"
    duration-slow: "300ms"
    ease-out: "cubic-bezier(0.22, 1, 0.36, 1)"
    spring-snappy: "stiffness 460, damping 36, mass 0.9"
    spring-sheet: "stiffness 380, damping 34, mass 0.95"
---

# VaultMed Design System Rationale

VaultMed is a private, multi-generational family health vault used across Windows, macOS, Linux, Android, iOS, and iPadOS PWAs. Its design prioritizes **calm clarity, instant readability for older eyes, zero-friction hospital access, and strict WCAG 2.2 AA contrast** across all 43 built-in themes.

## Principles
1. **60-30-10 Neutral Discipline:** Surfaces and text carry 90% of the visual field; the active theme's single `--vm-accent` token is reserved for primary actions, active navigation, and focus indicators.
2. **Minimum 12px Floor:** Everyday reading views avoid sub-12px micro-text. Numeric dates, counts, sizes, and lab results always use `tabular-nums`.
3. **One Outline Icon Family:** All icons come from `lucide-react` on a consistent stroke grid, paired with clear text labels for critical actions. Raw Unicode glyphs (`✓`, `↑`, `↓`) are replaced by outline icons.
4. **Concentric Radii & Calm Elevation:** Nested surfaces step down cleanly (`24px` sheet -> `16px` card -> `12px` control). Subtle frosted translucency is restricted strictly to floating chrome (sticky search bar, mobile bottom nav, toasts, and sheets).
5. **Respectful Motion:** Short, interruptible spring and ease-out transitions clarify spatial changes (tabs, sheets, modals, cards). Body prose and clinical values are never animated, and `prefers-reduced-motion` is honored globally.
