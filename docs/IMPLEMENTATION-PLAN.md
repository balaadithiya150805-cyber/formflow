# FormFlow (MVP-A) Implementation Plan & Stack Feasibility

**Repository:** `d:\gflow\skillrepo`  
**Kit Location:** `formflow-kit/`  
**Target Release:** `v0.1.0` — MVP-A (Schema Hub Platform Core)  
**Current Status:** `P0 not started`

---

## 1. Stack Feasibility & Environment Check

### 1.1 Local Environment Findings
Checked on this machine:
- **Node.js:** `v24.14.1` (installed)
- **Git:** `v2.53.0.windows.1` (installed)
- **Docker:** `v29.9.3` (installed; Testcontainers & Docker Compose require Docker Desktop running on the host)
- **pnpm:** **Not found on PATH** (`pnpm` command not recognized). Must be enabled via `corepack enable` or installed via `npm install -g pnpm` before P0.

### 1.2 Architectural & Stack Feasibility Assessment
All chosen technologies in `AGENTS.md` are **feasible and well-matched** to the requirements, with a few specific integration details to handle carefully in P0:

| Layer | Planned Stack | Feasibility | Notes & Risks to Handle |
|---|---|---|---|
| **Monorepo** | `pnpm` workspaces + TypeScript (strict) | Feasible | Enable `pnpm` first. Keep `form-package-spec`, `schema-compiler`, and `workflow-engine` pure (no Nest/Kysely/`pg`/`fs`/`fetch`). |
| **Backend** | NestJS + Zod + Pino | Feasible | Pin exact versions. Configure Pino redaction for tokens, passwords, and sensitive IDs. |
| **Database** | PostgreSQL 16 (only stateful service) | Feasible | Transactional DDL, `FORCE ROW LEVEL SECURITY`, `set_config(..., true)` transaction-local tenant context, and `pg_advisory_xact_lock` are all native PG 16 features. |
| **Data Access** | Kysely + `pg` (no Prisma) | Feasible | Essential choice: Prisma cannot query runtime-generated tables (`forms.f_*`), whereas Kysely handles dynamic table/column identifiers and raw DDL cleanly. |
| **Schema & Forms** | Ajv (draft-07 strict) + RJSF | Feasible (with caveat) | RJSF v5+ defaults to `@rjsf/validator-ajv8`. Verify/pin draft-07 configuration in P0 so backend Ajv and frontend RJSF validate identically, and record in `docs/DECISIONS.md`. |
| **Frontend** | React + Vite + Tailwind + Radix + Lucide + i18next | Feasible | Bundle Noto Sans / Noto Sans Tamil / Noto Sans Devanagari locally (no CDN). Enforce CSS tokens and 4-state UI pattern (`loading`, `empty`, `error`, `denied`). |
| **Auth / Crypto** | `argon2` (argon2id) + asymmetric JWT (`kid`) | Feasible (with caveat) | Verify `argon2` prebuilt N-API binary works on Node `v24.14.1` on Windows during P0; benchmark parameters on target hardware. |
| **Testing** | Jest + Supertest + Testcontainers + Playwright + `axe-core` | Feasible | Requires Docker Desktop running for `pnpm test:int`. Configure `ts-jest` or `@swc/jest` cleanly for TypeScript workspace imports. |

---

## 2. Pre-Implementation Setup (Before P0)

1. **Install/enable `pnpm`**: Run `corepack enable` (or `npm install -g pnpm`) and verify `pnpm -v`.
2. **Root layout decision**: `formflow-kit/START-HERE.md` expects the contents of `formflow-kit/` (including hidden `.claude/`) to live at the repository root. Decide whether to move `formflow-kit/*` to `d:\gflow\skillrepo\` before creating `apps/` and `packages/`.
3. **Fill kit TODOs**: Populate owner/contact/date fields in `docs/STATUS.md`, `docs/GOVERNANCE.md`, `docs/RISKS.md`, and `SECURITY.md`, and track the 8 open NIC mentor questions in `docs/DECISIONS.md`.

---

## 3. Phased Implementation Plan (MVP-A: P0 – P6)

### Phase P0 — Monorepo Skeleton, Multitenancy/RLS & Auth
**Goal:** Establish workspace tooling, Postgres 16 infrastructure, strict tenant isolation, and authentication.  
**Requirements:** `RQ-01`, `RQ-02`, `RQ-03`

1. **Monorepo & Tooling**
   - Initialize `pnpm-workspace.yaml` and root `tsconfig.base.json` (strict mode).
   - Scaffold:
     - `apps/api` (NestJS)
     - `apps/web` (React + Vite)
     - `packages/form-package-spec`
     - `packages/schema-compiler`
     - `packages/workflow-engine`
     - `packages/shared`
   - Add `docker-compose.yml` (PostgreSQL 16 only) and `.env.example` (variable names only).
   - Add CI workflow running `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:int`, `pnpm build`.
   - Verify RJSF JSON Schema draft-07 compatibility and log in `docs/DECISIONS.md`.
2. **Database Roles, Core Schema & Forced RLS (Tests First)**
   - Write failing RLS and role-privilege integration tests first (`rls.spec`, `tenant-404.spec`, `roles.spec`).
   - Create DB roles: `formflow_owner` (migrations), `formflow_ddl` (`CREATE` in schema `forms`), `formflow_app` (DML only, no DDL).
   - Set up Kysely migrator under `formflow_owner` and create core tables: `identities`, `tenants`, `memberships`, `departments`, `designations`, `audit_logs`, `outbox`, `ref_counters`.
   - Enable and `FORCE ROW LEVEL SECURITY` with `tenant_isolation` policies on all tenant-owned tables.
   - Implement the single transaction-scoped tenant-context helper (`SELECT set_config('app.current_tenant_id', $1, true)`).
3. **Platform Interfaces & Auth (Tests First)**
   - Implement ports in `apps/api`: `PasswordHasher` (argon2id), `EventPublisher` (outbox), `Cache` (in-process LRU), `FileStore` (local private dir), `Mailer` (no-op logger), `Clock`, `IdGenerator`.
   - Write failing auth/RBAC tests (`auth.spec`, role-endpoint matrix).
   - Implement login, logout, 15-min asymmetric JWT (`kid`), rotating refresh tokens (hashed in Postgres, `HttpOnly`/`Secure`/`SameSite=Strict` cookie, family revocation on reuse), rate limiting, and RBAC policy guards (`platform_admin`, `tenant_admin`, `officer`, `applicant`).

**Exit Criterion:** Cross-tenant RLS and role-isolation test suite passes against real PostgreSQL.

---

### Phase P1 — Form Package Spec & Pure Schema Compiler
**Goal:** Build the pure, zero-I/O Form Package validator, compiler, diff classifier, and DDL planner.  
**Requirements:** `RQ-04`, `RQ-05`, `RQ-06`

1. **`packages/form-package-spec`**
   - Define TypeScript types for `manifest.json`, `form.schema.json`, `ui.schema.json`, `workflow.json`, and `labels/<lang>.json`.
   - Enforce size/depth limits (1 MB max, depth 8, 500 properties, 64-char keys) and safe YAML-to-JSON normalization.
   - Register custom `x-` keywords: `x-storage`, `x-relation`, `x-mask`, `x-datasource` (parsed, rejected at publish until MVP-C), `x-visible-when` (rejected until MVP-B).
2. **Golden-File & Hostile Fixtures (Tests First)**
   - Create `fixtures/<case>/package.json` with expected `expected.plan.sql` or `expected.errors.json` for:
     - Valid forms (scalars, constraints, 1-level repeating groups, local `$ref`).
     - Rejected constructs (`oneOf`, `anyOf`, `allOf`, `not`, `if/then/else`, `patternProperties`, recursive/remote `$ref`, arrays of scalars/arrays).
     - Hostile inputs (SQL fragments in keys, unicode lookalikes, reserved SQL words, system column collisions, oversized/deep payloads).
     - Safe vs. breaking diffs.
3. **`packages/schema-compiler` (Pure)**
   - Implement the 8-step pipeline: limits → Ajv draft-07 strict → supported-subset check → internal model (IR) → identifier whitelist (`f_<formcode>_g<gen>`, `c_<fieldkey>`, `references/reserved-words.md`) → safe/breaking diff classifier → workflow publish gates → DDL plan + route metadata + OpenAPI fragment.

**Exit Criterion:** All compiler golden-file, diff, and hostile-input tests pass with zero DB access.

---

### Phase P2 — Apply, Registry, Dry Run & Approval Gate
**Goal:** Safely execute compiled DDL plans against Postgres and persist immutable form/workflow versions.  
**Requirements:** `RQ-07`, `RQ-08`

1. **Registry Tables**
   - Add Kysely migrations for form definitions, form versions, workflow versions, route metadata, and OpenAPI fragments (with forced RLS).
2. **Dry Run & Apply Pipeline (`apps/api`)**
   - Implement per-form advisory lock + `SET LOCAL lock_timeout` + single-transaction execution under `formflow_ddl`.
   - **Dry Run**: Execute DDL inside a transaction, then `ROLLBACK`; return plan + safe/breaking diff summary.
   - **Publish / Approval Gate** (`tenant_admin` only): Execute DDL, `ENABLE` + `FORCE ROW LEVEL SECURITY` and create `tenant_isolation` policy on every generated table (and child table) in schema `forms`, `GRANT` DML to `formflow_app`, and write registry records in the same transaction.
3. **Integration Tests**
   - Test dry-run rollback, transactional apply, concurrent publish locking, and Postgres catalog check confirming every table in `forms` has RLS enabled and forced.

**Exit Criterion:** Uploading and approving a package creates real, RLS-forced tables in schema `forms`.

---

### Phase P3 — Generic Runtime
**Goal:** Serve any newly published form dynamically with zero redeploy or per-form controllers.  
**Requirements:** `RQ-09`, `RQ-10`, `RQ-11`

1. **Generic Endpoints (`/api/v1`)**
   - `GET /forms` (published tenant catalogue)
   - `GET /forms/:code/schema` (latest published schema + UI schema)
   - `POST /forms/:code/submissions` (create)
   - `GET /forms/:code/submissions/mine` (applicant's submissions)
   - `PUT /forms/:code/submissions/:id/resubmit` (when `RETURNED`)
   - `GET /forms/:code/records` (officers/admins; whitelisted typed-column filters + cursor pagination)
   - `GET /forms/:code/openapi.json`
2. **Transactional Submission & Revisions**
   - Validate payload with the compiled Ajv validator for the exact `form_version_id`.
   - Allocate reference number atomically via `ref_counters` (`INSERT ... ON CONFLICT DO UPDATE`).
   - In one transaction: insert immutable JSONB revision (`submissions`, keeping `data_snapshots` empty for MVP-C), insert/update typed projection row(s) in `forms.f_*`, initialize workflow at level 1, append audit event, and write outbox event.
   - Apply `x-mask` field masking on reads.
3. **Integration & Concurrency Tests**
   - Test valid/invalid submits, concurrent reference-number uniqueness, immutable resubmission revisions, JSONB/typed-row consistency, and cross-tenant 404s.

**Exit Criterion:** A newly published form accepts submissions and serves records with no redeploy.

---

### Phase P4 — Schema Hub UI & Generated Form UI
**Goal:** Deliver the browser-based developer and applicant experience following `ui-design-system`.

1. **Design System & Foundation (`apps/web`)**
   - Configure Tailwind + CSS design tokens, Radix UI primitives, Lucide icons, `i18next` (EN bundle first, `ta`/`hi` structure ready), and bundled Noto Sans fonts.
   - Implement layout shell (skip-to-content link, plain header with text-size controls `A- A A+`, left nav) and 4-state handling (`loading`, `empty`, `error` with `traceId`, `permission denied`).
2. **Schema Hub Screens**
   - Login & tenant selection.
   - Package upload/paste + validation report table (`path` + `message`).
   - Compile preview (Data model, API, Changes tabs with safe/breaking badges) + publish confirmation.
3. **Applicant Screens**
   - Auto-generated RJSF form page, applicant submissions list, and status timeline.

**Exit Criterion:** Developer upload → preview → publish → applicant submit works end-to-end in the browser.

---

### Phase P5 — Sequential Workflow, Inbox, Timeline & Audit Chain
**Goal:** Implement multi-level sequential approvals, officer inbox, and tamper-evident audit logging.  
**Requirements:** `RQ-12`, `RQ-13`, `RQ-14`, `RQ-15`, `RQ-16`

1. **`packages/workflow-engine` (Pure, Tests First)**
   - Write scenario matrix tests first: 1/2/3-level approve, reject, return + resubmit to **same level**, self-approval blocked (SoD), ineligible officer blocked, concurrent approve (409).
   - Implement pure state machine: `SUBMITTED → IN_REVIEW(level k) → APPROVED | REJECTED | RETURNED`.
2. **Workflow Persistence & Inbox (`apps/api` + `apps/web`)**
   - Designation + department-based officer resolution; `SELECT ... FOR UPDATE` on task actions with idempotency key support.
   - Officer inbox (pending tasks for officer's designation + department at current level) and applicant timeline (hiding internal notes).
   - Build Officer Inbox and Review/Act UI screens (approve/reject/return dialogs with required remarks).
3. **Append-Only Hash-Chained Audit Log (Tests First)**
   - Write tamper-detection and canonical-JSON hash-vector tests first.
   - Implement per-tenant gapless `seq_num` (advisory lock per tenant chain), `SHA256` over canonical JSON, and DB trigger blocking `UPDATE`/`DELETE` for `formflow_app`.
   - Expose `GET /api/v1/audit/verify` and `GET /api/v1/audit/chain-head`.

**Exit Criterion:** 1/2/3-level workflow scenarios pass and `audit/verify` detects single-byte tampering.

---

### Phase P6 — Hardening, Accessibility, Docs & `v0.1.0` Release
**Goal:** Verify security, accessibility, performance baselines, and release readiness.  
**Requirements:** `RQ-17`

1. **E2E & Accessibility**
   - Playwright E2E suite: upload package → compile preview → publish → submit → return/resubmit → approve.
   - `axe-core` audit on all main screens: zero serious/critical WCAG 2.1 AA violations.
2. **Security & Governance Checklist (`docs/GOVERNANCE.md`)**
   - Run `security-reviewer` and `scope-guard` agents.
   - Run `pnpm audit`, verify dependency licenses, test DB backup & restore, seed fake demo tenants, and record any measured benchmarks in `docs/EVALUATION-LOG.md`.
   - Update `README.md`, `CHANGELOG.md`, `STATUS.md`, `REQUIREMENTS.md`, and tag `v0.1.0`.

---

## 4. Out of Scope for MVP-A (Deferred)
- **MVP-B:** Parallel groups (`ALL`/`ANY`/`QUORUM`), JsonLogic conditional routing, delegation, SLA escalation (`pg-boss`/`graphile-worker` on Postgres), full workflow verifier.
- **MVP-C:** Form Studio drag-and-drop builder, EN/TA/HI label bundles, external data connectors (Postgres/REST/CSV) & snapshots.
- **Infrastructure:** Redis, BullMQ, MinIO, Kafka, Socket.IO, and SMTP mailer (kept behind interfaces in `platform-interfaces`).
