---
name: ui-design-system
description: Use for ANY frontend work - screens, components, layout, styling, copy text, forms, tables, loading or error states, accessibility, keyboard support, drag-and-drop, translations or Indic text. Load before writing React or Tailwind code, and before reviewing UI. Enforces a plain, accessible government-style interface; never generate flashy AI-style design.
---

# UI design system

Goal: a serious, restrained government/enterprise application. Dense, predictable, readable.

## Forbidden
Gradients, glassmorphism, glow, neon, blurred blobs, purple/pink palettes, decorative
illustration, hero banners, emoji as icons, oversized marketing typography, animated
flourishes, placeholder-as-label, generic template kits.

## Tokens (single source: tailwind.config + CSS variables; verify contrast with axe)
```css
:root {
  --bg: #FFFFFF; --surface: #F3F4F6; --border: #D1D5DB;
  --text: #1F2937; --text-muted: #4B5563;
  --primary: #1B365D;   /* header, primary buttons */
  --accent: #1D5FA8;    /* links, focus ring */
  --success: #166534; --warning: #92400E; --error: #B42318; --info: #1D5FA8;
  --radius: 4px; --space: 8px;
}
```
Status colours are only for status. Every text/background pair >= 4.5:1.

## Type and layout
System font stack for UI; Noto Sans, Noto Sans Tamil, Noto Sans Devanagari for Indic text
(bundled, not CDN). Base 14-16px, modest scale. Plain header (department name, language
switcher, text-size A- A A+), left navigation for admin/officer screens, bounded content
width, 8px grid, 1px borders instead of shadows (shadows only on popovers/dialogs).

## Components (Radix primitives + Tailwind, Lucide icons used sparingly)
Data table (sortable headers, filters, pagination), form fields with visible labels above,
inline validation text, primary/secondary/danger buttons, status badges, breadcrumb,
stepper for approval progress, tabs, dialog for confirm (approve/reject/return need remarks).

## Every screen has all four states
Loading, empty (with next step), error (with retry and traceId), permission denied.

## Accessibility (WCAG 2.1 AA, GIGW 3.0 alignment)
Skip-to-content link; visible focus outline; full keyboard operation; ARIA live regions for
async errors; labels bound to inputs; no colour-only meaning; tables with headers.
Drag-and-drop (Studio) ALWAYS has a non-drag alternative: Add field, Move up, Move down.
Run axe-core in E2E; zero serious/critical violations before a screen is "done".

## Language
All strings via i18next keys, never hardcoded. English first, structure ready for ta/hi.
Test layouts with long Tamil strings. Format dates, numbers and currency by locale
(`Intl`, en-IN digit grouping). No machine translation in the UI without human review.

## Copy
Plain official language: "Submit application", "Return for correction", "Application
reference". No exclamation marks, no chatty tone.

## Schema Hub screens (MVP-A)
Upload/paste package; validation report (table of path + message); compile preview (tabs:
Data model, API, Changes with safe/breaking badges); publish confirmation; generated form
page (RJSF); applicant list + status timeline; officer inbox + review/act screen.

## Review checklist
Tokens only (no hex in components) | 4 states | keyboard path | focus visible | contrast |
long-text test | no forbidden styles | strings externalised | copy is plain.
