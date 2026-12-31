# FormFlow — UI Design Specification

*(Multi-Tenant Civic Forms, Workflows & Approvals Platform — Sector 1 + Sector 2)*

> **Scope Rule:** Apply this design system **only** to the existing FormFlow screens and components in `apps/web` (Sector 1 Runtime + Sector 2 Form Studio). Brand everything as **FormFlow** (no legacy placeholder names, no official government emblems, no Ashoka Chakra, no NIC logos). Do **not** add unimplemented backend features (no QR PDF verification, no external Data Sources, no Notifications centre, no Register/Reset Password flows, no hardcoded domain forms).

---

## 1. Visual Language & Design Foundations

The FormFlow visual language is calm, authoritative, and document-like: generous whitespace, crisp `1px` bordered white cards on a soft cool canvas (`#F5F5FC`), a single authoritative **Royal Indigo** (`#5B3FD6`) primary colour, and **Aqua** (`#0B7A8C`) as a supporting trust/verification accent.

### 1.1 Colour Palette (Royal Indigo + Aqua)

| Token | Hex | Measured Contrast | Primary Usage |
| :--- | :--- | :--- | :--- |
| `--ff-primary` | `#5B3FD6` | `6.72:1` (white on primary, AA) | Primary buttons, links, active indicators, focus rings |
| `--ff-primary-strong` | `#3B23A8` | `10.54:1` (white on strong, AAA) | Hover/pressed primary states, active accents |
| `--ff-primary-tint` | `#ECE9FF` | `8.87:1` (`#3B23A8` on tint, AAA) | Active sidebar item fill, selected rows, code/eyebrow badges |
| `--ff-primary-tint-soft` | `#F2F1FF` | — | Soft callouts, JSON/SQL schema highlights |
| `--ff-indigo-border` | `#D5D3F5` | — | Borders on tinted panels and selected builder cards |
| `--ff-ink` | `#151A33` | `17.11:1` (on white, AAA) | Headings and primary body text (deep navy, not pure black) |
| `--ff-text-secondary` | `#4A5473` | `7.48:1` (on white, AAA) | Descriptions, supporting copy, field labels |
| `--ff-text-muted` | `#626C8C` | `5.19:1` (on white, AA) | Meta text, captions, placeholders, timestamps |
| `--ff-border` | `#D5DBEC` | — | `1px` input, card, table, and divider borders |
| `--ff-surface-page` | `#F5F5FC` | — | Application canvas and section backgrounds |
| `--ff-surface-card` | `#FFFFFF` | — | Cards, panels, inputs, tables, dialogs |
| `--ff-surface-subtle` | `#FCFCFF` | — | Alternating table rows, quiet nested panels |
| `--ff-surface-alt` | `#F2F4FB` | — | Summary stat tiles, info tiles |
| `--ff-aqua` | `#0B7A8C` | `5.03:1` (on white, AA) | Trust/published accents, schema synced indicators |
| `--ff-aqua-deep` | `#0B6F82` | `5.82:1` (on white, AA) | High-emphasis aqua hover/pressed details |

### 1.2 Semantic Status Colours

**Strict Rule:** Colour is never the only signal. Every status badge, alert banner, and validation error must pair colour with an icon and explicit text.

| Status | Base | Ink on Tint | Surface Tint | Contrast | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Success** | `#0B7A54` | `#0A5C40` | `#E1F7EE` | `7.16:1` (AAA) | Approved, Published, Active officers > 0, 100% i18n coverage |
| **Warning** | `#A65708` | `#7A4708` | `#FFF1CC` | `6.85:1` (AA) | Returned for correction, Draft, Pending review, Incomplete step |
| **Error** | `#C2272E` | `#8F1D1D` | `#FDECEC` | `7.79:1` (AAA) | Rejected, Validation errors, Failed sign-in, 0 active officers |

*(Note: Decorative amber `#F5B82E` must never be used for body text.)*

### 1.3 Typography

* **Primary UI Font:** Bundled `Noto Sans`, `Noto Sans Tamil`, `Noto Sans Devanagari` (already loaded via `@fontsource`, ensuring zero visual jump across `EN | தமிழ் | हिन्दी`).
* **Monospace Font:** `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` with `tabular-nums` for form codes, submission reference IDs, version tags (`v1.0`), JSON Schema, and SQL DDL.
* **Type Scale:**
  * `headline-lg`: `28px / 36px`, weight `700`, tracking `-0.25px` — Main page titles
  * `headline-md`: `22px / 30px`, weight `600`, tracking `-0.1px` — Screen/section titles
  * `title-lg`: `18px / 26px`, weight `600` — Card/panel headings, dialog titles
  * `title-md`: `16px / 24px`, weight `600` — Form section labels, card titles
  * `body-md`: `14px / 22px`, weight `400` — Standard UI copy, table cells (never below `14px` on desktop)
  * `label-lg`: `14px / 20px`, weight `600` — Buttons, field labels, tabs
  * `label-md`: `12px / 16px`, weight `600`, tracking `+0.25px` — Eyebrows, chips, badges, helper labels
  * `mono-md`: `13px / 18px`, weight `600`, tracking `+0.5px` — Codes, IDs, JSON, SQL
* **Typesetting:** Sentence case everywhere; uppercase reserved strictly for short codes and eyebrow tags.

### 1.4 Layout, Spacing, Radii, Elevation & Motion

* **Spacing Scale:** `8px` base grid (`4, 8, 16, 24, 32, 48px`; `4px` micro-step for icon-to-label alignment).
* **Desktop Container:** Persistent left sidebar (`~240px–250px`) + fluid main content canvas up to `1280px–1440px` with `24px–32px` gutters. Collapses cleanly on narrow viewports.
* **Border Radius:** `4px` (inline status badges, code chips), `8px` (buttons, inputs, selects, cards, dialogs), `12px` (large outer containers/auth card), `9999px` (language switcher pills, avatars).
* **Elevation:** Hierarchy via surface contrast (`#FFFFFF` on `#F5F5FC`) and `1px solid #D5DBEC`. Restrained shadows only: `0 1px 2px rgba(17,24,39,0.05)` for cards, `0 4px 12px rgba(17,24,39,0.06)` for popovers/dialogs. No glassmorphism, no neon glows, no heavy drop shadows.
* **Motion & Focus:** `150ms ease-out` for hover/pressed/focus transitions; `200ms cubic-bezier(0.2, 0, 0, 1)` for panels/dialogs; respect `prefers-reduced-motion`. Every interactive control must have a visible `2px` Royal Indigo (`#5B3FD6`) focus ring with `2px` offset.

---

## 2. Core Components & RJSF Form Theme

### 2.1 Buttons & Controls

* **Primary Button:** `bg-[#5B3FD6] hover:bg-[#3B23A8] text-white rounded-lg h-10 px-4 text-sm font-semibold` (40px height, verb-first labels like *Sign in*, *Save draft*, *Submit*, *Publish*).
* **Secondary / Outline Button:** `bg-white border border-[#D5DBEC] text-[#151A33] hover:bg-[#F5F5FC] rounded-lg h-10 px-4 text-sm font-semibold`.
* **Ghost / Table Action:** Text-only `#5B3FD6` hover `#3B23A8` with at least `8px` separation.
* **Officer Decision Buttons:**
  * **Approve:** `#0B7A54` fill (`text-white`) or `#E1F7EE` tint with `#0A5C40` text.
  * **Return for correction:** `#FFF1CC` tint with `#7A4708` text and `#A65708` border.
  * **Reject:** `#FDECEC` tint with `#8F1D1D` text and `#C2272E` border.

### 2.2 Forms & Tailwind RJSF Theme (`apps/web/src/components/RjsfTheme.tsx`)

Tailwind Preflight strips browser defaults, so **every `<Form />` (RJSF) and native input** must use this unified theme:

* **Label above field:** `block text-sm font-semibold text-[#151A33] mb-1.5`; required fields show a visible `#C2272E` `*`.
* **Inputs (`text`, `email`, `password`, `number`, `date`, `select`, `textarea`):** `w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] placeholder:text-[#626C8C] transition-colors focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25`
* **Validation Error State:** Input switches to `border-[#C2272E]`; inline error sits directly below (`text-xs font-medium text-[#C2272E] mt-1.5`) with an error icon/prefix.
* **Checkboxes / Radios:** Aligned flex row (`gap-2.5 items-center`), visible `h-4 w-4` control accented `#5B3FD6`, clickable label.
* **Nested Objects & Repeating Groups (`ObjectFieldTemplate`, `ArrayFieldTemplate`):** Clean `#FCFCFF` card container (`border border-[#D5DBEC] rounded-lg p-4 space-y-4`) with clear `+ Add` and `Remove` outline buttons.
* **Apply to all RJSF instances:** `DynamicFormPage.tsx`, `SubmissionsPage.tsx` (resubmit flow), and `FormStudioPage.tsx` (Live Preview tab).

### 2.3 Cards, Tables, Stat Tiles & Timelines

* **Stat Tiles:** `#F2F4FB` surface, `rounded-lg`, `1px solid #D5DBEC`, `label-md` caption above prominent `24px` bold metric.
* **Tables:** White card container (`rounded-lg border border-[#D5DBEC]`), `1px` row dividers, sentence-case headers (`text-xs font-semibold text-[#626C8C]`), mono codes/IDs, semantic status badges (icon + text), compact action cluster per row, and clear empty states with a reset/primary action.
* **Approval Timelines:** Vertical timeline with step indicator dot/icon, level & officer designation, timestamp, status badge, and remarks callout.

---

## 3. Screen-by-Screen Blueprint (Existing FormFlow Modules Only)

### 3.1 Global Chrome (`AppShell.tsx`)

* **Skip Link:** Accessible "Skip to main content" link at top for keyboard users.
* **Persistent Left Sidebar (`~240px`, `#FFFFFF`, `border-r border-[#D5DBEC]`):**
  * Top brand lockup: Simple geometric rounded-square mark + **FormFlow** (`Multi-Tenant Platform` subtitle).
  * Role-appropriate navigation links (Forms Catalogue, My Submissions, Officer Inbox, Form Studio). Active link uses `#ECE9FF` fill, `#3B23A8` semibold text, and a `3px` left `#5B3FD6` indicator bar.
  * Bottom tenant/user summary card + Sign out button.
* **Top Utility Bar (`#FFFFFF`, `border-b border-[#D5DBEC]`):**
  * Left: Current section context / breadcrumb.
  * Right: Pill-shaped language switcher (`EN | தமிழ் | हिन्दी` with active Royal Indigo pill) + optional `A- / A / A+` font-size control (adjusting root scale cleanly without overlap).
* **Compact Footer Status Bar:** Subtle `#FFFFFF` / `#FCFCFF` bar with screen context and open-source prototype note.

### 3.2 Sign In (`LoginPage.tsx`)

* Centered white card (`max-w-md`, `rounded-xl`, `border border-[#D5DBEC]`, `p-8`) on `#F5F5FC` canvas with **FormFlow** geometric brand lockup.
* Inline `#FDECEC` error alert banner (icon + title + explanation) when sign-in fails.
* Clean vertical inputs for Tenant slug, Email address, and Password (with show/hide visibility toggle) and full-width Royal Indigo **Sign in** button.

### 3.3 Forms Catalogue & Dynamic Form (`DynamicFormPage.tsx`)

* **Catalogue view:** Clean search/filter bar + white service cards showing mono form code eyebrow (`#ECE9FF` badge), version tag, title, summary, and Royal Indigo **Apply** button.
* **Form filling view:** Breadcrumb back to catalogue, document-style white form card (`max-w-3xl`, `rounded-xl`, `border border-[#D5DBEC]`, `p-6 md:p-8`) rendering the published schema via `RjsfTheme` with crisp input boxes, clear required markers, and Royal Indigo **Submit** button.

### 3.4 Applicant Submissions & Resubmit (`SubmissionsPage.tsx`)

* **Dashboard Header & Stat Tiles:** Top row of `#F2F4FB` stat tiles (Total, Pending/In Review, Returned, Approved).
* **Returned Action Banner:** If any submission is `returned`, surface a prominent `#FFF1CC` / `#FDECEC` alert banner with direct **Fix & resubmit** action.
* **Submissions Table:** White bordered card with mono Reference ID, Form title, Updated date, semantic Status Badge (icon + text), and action button.
* **Detail & Resubmit View:** Two-column layout — left shows submitted details (or `RjsfTheme` resubmit form when returned), right shows the vertical **Application progress** timeline with officer remarks.

### 3.5 Officer Task Inbox & Review (`OfficerInboxPage.tsx`)

* **Inbox Header:** Page title + signed-in officer badge (name & designation).
* **Filter Tabs & Bar:** `Pending` / `Decided` tabs with Royal Indigo active underline + count chips, plus search/form filter controls.
* **Queue Table:** Mono Reference ID, Form, Applicant, Submitted date, Approval Level badge, and Royal Indigo **Review** button.
* **Application Review Panel:** Two-column layout — left displays structured submitted data cards; right displays the **Approval timeline** and sticky **Record your decision** card (officer remarks textarea with mandatory note for Return/Reject, plus semantic **Approve**, **Return for correction**, and **Reject** buttons).

### 3.6 Form Studio (`FormStudioPage.tsx`)

* **Studio Header Bar:** Form code/title, draft status chip (`Draft` in `#FFF1CC` or `Published` in `#E1F7EE`), and action cluster: **Save draft** (secondary), **Preview compile** (secondary), and **Publish** (Royal Indigo primary).
* **Clean Tab Bar (Indigo active underline):**
  1. **Canvas (3-Pane Builder):**
     * Left: **Add fields** palette grouped by Basic / Choice / Group with click-to-add buttons.
     * Center: Sortable field cards (`dnd-kit`) with keyboard **Move up / Move down / Remove** buttons; selected card gets `#5B3FD6` border + `#F2F1FF` tint.
     * Right: **Field settings** inspector with crisp bordered inputs, required checkbox, and inline options editor.
  2. **Translations:** Language toggles (`EN`, `TA`, `HI`), live coverage badge (`100%` green vs. missing count amber/red), and clean Key × Language matrix table with bordered inputs.
  3. **Workflow (Approval Steps):** Ordered `1..N` level cards with numbered `#5B3FD6` square badges (`1`, `2`, `3`), keyboard Move up/down & Remove controls, live `designation` & `departmentScope` dropdowns, and real-time **Active Officer Badge** (`#E1F7EE` green count vs. `#FDECEC` red `0 active officers — publish blocked`).
  4. **Live Preview:** Non-submitting `RjsfTheme` preview inside a white document card with inline `EN | தமிழ் | हिन्दी` language toggle.
  5. **Raw JSON:** Monospace `#F2F1FF` / `#FCFCFF` bordered editor with two-way sync status badge.
  6. **Data Model & Changes:** Structured tables for compiled target tables/columns, keyboard-focusable (`tabIndex={0}`) SQL DDL `<pre>` block, and `g1` safe vs. `g2` breaking diff badges.

---

## 4. Non-Negotiable Quality Guardrails

1. **No Backend / Route Changes:** Keep all existing API endpoints, auth/RLS flows, and routes untouched.
2. **100% i18n Parity (`en.json`, `ta.json`, `hi.json`):** Zero hardcoded English text in JSX. Any new label/key must be added across all three locale files with matching `{{...}}` placeholders so `i18n-parity.spec.ts` passes.
3. **WCAG 2.1 AA (`axe-core`):** Maintain `>= 4.5:1` contrast, visible Indigo focus rings, `tabIndex={0}` on scrollable `<pre>` blocks, and all existing Playwright test locators (`mvp-a.spec.ts` and `studio.spec.ts`).