---
name: "LifeAdmin Glass"
description: "iOS-style frosted glassmorphism design system for personal finance and household administration."
---

## Overview

LifeAdmin Glass pairs crisp, high-contrast personal finance typography with dark frosted glassmorphism. Translucent dark-navy glass shells (`bg-light-mesh-navy/55 backdrop-blur-xl`) float over a vibrant ambient mesh backdrop blending deep navy, cobalt blue, warm amber, and coral. Inside each glass shell, luminous white-to-ice-blue cards (`from-light-surface-container-lowest/95 to-light-secondary-container/95`) keep bills, tasks, and household details effortless to scan, while rose-crimson accents are reserved strictly for overdue alerts and destructive actions.

## Colors

Crisp white headings (`#F8FAFC`) and ice-blue labels (`#DBEAFE`) sit directly on dark frosted glass shells (`#0B0F1A` at 55% opacity), while high-contrast ink (`#0F172A`) and deep cobalt (`#1E3A8A`) anchor luminous white-to-ice-blue inner cards. Overdue counts and destructive actions use rose-crimson (`#9F1239` on `#FFE4E6`) so urgent items stand out without turning neutral or upcoming items into alerts.

```yaml
colors:
  light:
    primary: "#0F172A"
    on-primary: "#FFFFFF"
    primary-container: "#1D4ED8"
    on-primary-container: "#FFFFFF"
    secondary: "#1D4ED8"
    on-secondary: "#FFFFFF"
    secondary-container: "#DBEAFE"
    on-secondary-container: "#1E3A8A"
    tertiary: "#C2410C"
    on-tertiary: "#FFFFFF"
    error: "#9F1239"
    on-error: "#FFFFFF"
    error-container: "#FFE4E6"
    on-error-container: "#881337"
    background: "#0B0F1A"
    on-background: "#F8FAFC"
    surface: "#F8FAFC"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F1F5F9"
    surface-container: "#E2E8F0"
    on-surface: "#0F172A"
    on-surface-variant: "#334155"
    outline: "#64748B"
    outline-variant: "#CBD5E1"
    mesh-navy: "#0B0F1A"
    mesh-teal: "#1D4ED8"
    mesh-sand: "#FB923C"
  dark:
    primary: "#93C5FD"
    on-primary: "#0F172A"
    surface: "#0F172A"
    on-surface: "#F8FAFC"
    on-surface-variant: "#CBD5E1"
    outline: "#64748B"
    outline-variant: "#334155"
```

## Typography

Sculpted geometric hierarchy using **Alata** for display figures, section headers, and screen titles paired with **Instrument Sans** for dense financial rows, dates, and UI controls. All currency values and dates use `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Alata"
    fontSize: 36px
    fontWeight: 400
    lineHeight: 42px
    letterSpacing: -0.4px
  display-lg-mobile:
    fontFamily: "Alata"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: -0.3px
  headline-lg:
    fontFamily: "Alata"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 30px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Alata"
    fontSize: 20px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: -0.1px
  title-lg:
    fontFamily: "Alata"
    fontSize: 17px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.1px
```

## Layout & Spacing

Spacious `8px` grid layout on `390px` mobile viewports with `16px` horizontal page margins, `16px` vertical card gaps, and `44px` (`min-h-[44px] min-w-[44px]`) minimum tap targets on all interactive controls.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Two-tier **Dark Frosted Glassmorphism**:
- Outer section shells use translucent dark-navy glass (`bg-light-mesh-navy/55 backdrop-blur-xl`) with `1px` crisp white borders (`border-light-surface-container-lowest/35`) and deep ambient shadows (`shadow-[0_12px_36px_rgba(11,15,26,0.32)]`).
- Inner list rows, stat tiles, and detail cards use luminous high-opacity gradients (`from-light-surface-container-lowest/95 to-light-secondary-container/95` with `border-light-secondary/40` for neutral/upcoming items; `to-light-error-container/95` strictly for overdue items).
- Bottom navigation bar uses 75% dark frosted glass (`bg-light-mesh-navy/75 backdrop-blur-xl`) with a `1px` top border (`border-light-surface-container-lowest/30`).

## Shapes

Smooth iOS squircle-inspired radii: `20px` (`rounded-lg`) for primary floating glass cards, `14px` (`rounded-md`) for nested rows and inputs, and `9999px` (`rounded-full`) for segmented pills and action buttons.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 14px
  lg: 20px
  xl: 28px
  full: 9999px
```

## Motion & Micro-interaction

Fluid `150ms` ease-out transitions for tap feedback and segmented tab switches.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
```

## Voice & Content Strategy

Concise, calm, privacy-first financial clarity. Sentence case for action labels, `tabular-nums` for all dollar figures and due dates.
