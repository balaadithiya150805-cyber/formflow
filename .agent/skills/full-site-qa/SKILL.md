---
name: full-site-qa
description: Reusable full-site QA and bug-fixing workflow for the FormFlow monorepo (apps/web, apps/api, packages/*). Audits static build health, API RBAC/tenant isolation, runtime console/network errors, role-based route guards, desktop/mobile overflow, and WCAG 2.1 AA accessibility across all routes and seeded roles.
---

# Full-Site QA (`full-site-qa`)

Run this workflow to audit the entire FormFlow monorepo, catch runtime/API/UI/accessibility bugs across every role and viewport, fix root causes cleanly, and verify 100% pass.

## Prerequisites
- Local services running (Postgres, Redis if enabled, `apps/api` on `http://localhost:3000`, `apps/web` on `http://localhost:5173`).
- Demo tenants seeded via `pnpm seed` (`alpha` / `beta`, password `DemoUser!2026`).

## Step 1: Static & Build Verification
1. Run:
   - `pnpm lint`
   - `pnpm typecheck`
   - `pnpm test` (includes `apps/web/test/i18n-parity.spec.ts` for `en.json` / `ta.json` / `hi.json` parity)
   - `pnpm build`
2. Verify zero unused/broken imports, zero TypeScript errors, and zero ESLint errors across `packages/*`, `apps/api`, and `apps/web`.

## Step 2: Backend & API Health + RBAC Verification
1. Verify Postgres (and Redis if configured) connectivity.
2. Probe `GET http://localhost:3000/api/v1/health` (or `/health`) and inspect API logs for unhandled exceptions.
3. Verify authentication and Admin-only RBAC guards:
   - Unauthenticated requests to protected endpoints return `401 Unauthorized`.
   - Non-admin tokens (`applicant`, `officer`) calling `POST /api/v1/hub/publish` and `/api/v1/studio/*` return `403 Forbidden`.
   - Tenant scoping always derives from the authenticated session token, never from request body or query params.

## Step 3: Full-Site Runtime Browser Audit (Playwright)
Run `apps/web/e2e/full-site-qa.spec.ts` alongside existing E2E specs (`mvp-a.spec.ts`, `studio.spec.ts`, `json-builder.spec.ts`):
1. **Listeners** attached before navigation:
   - `console` (`msg.type() === 'error'`): fail on unexpected runtime/React/Vite console errors.
   - `pageerror`: fail on uncaught exceptions.
   - `response` (`res.status() >= 400`): fail on unexpected HTTP errors (exclude expected unauthenticated `401` on `/api/v1/auth/refresh` during initial `/login` check and deliberate RBAC `403` probes).
2. **Route Crawl Across All Seeded Roles**:
   - Admin (`admin@alpha.gov.example`): `/hub`, `/studio`, `/admin/build-json`, `/admin/upload-package`, `/inbox`, `/forms`, `/submissions`.
   - Applicant (`applicant@alpha.gov.example`): `/forms`, `/submissions` (must redirect away from `/hub`, `/studio`, `/admin/build-json`, `/admin/upload-package`).
   - L1 Officer (`clerk@alpha.gov.example`): `/inbox`, `/forms`, `/submissions` (must redirect away from Admin routes).
   - L2 Officer (`tahsildar@alpha.gov.example`): `/inbox`, `/forms`, `/submissions` (must redirect away from Admin routes).
3. **Strict Role Isolation**:
   - Non-admin users never see Admin sidebar links (`Schema Hub`, `Form Studio`, `Build a form`, `Upload package`).
   - Non-admin DOM text never exposes raw JSON schema markers (`"$schema"`, `"additionalProperties"`).
4. **Responsive Layout & Overflow**:
   - Check both desktop (`1440x900`) and mobile (`390x844`) viewports for horizontal overflow (`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`).
5. **Accessibility (`axe-core`)**:
   - Run `AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()` on audited routes.
   - Zero `critical` or `serious` violations allowed.
6. **Core End-to-End Flows**:
   - Covered by `json-builder.spec.ts` (Build a form -> Make JSON -> Check & preview -> Download ZIP -> Upload package -> Publish -> Applicant view + RBAC), `mvp-a.spec.ts` (Schema Hub publish -> Applicant submit -> L1 approve -> L2 return -> resubmit -> L2 approve), and `studio.spec.ts` (Form Studio build -> preview -> translations -> workflow -> publish).

## Step 4: Fix-and-Reverify Policy
- Fix root causes cleanly without modifying unrelated files or weakening tests/lint rules.
- Never silence console errors or bypass RBAC/accessibility checks.
- After any fix, re-run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e`.
- Report results in a structured summary:
  - **Issues Found**
  - **Root Cause**
  - **Fixes Applied**
  - **Final Verification Matrix**
