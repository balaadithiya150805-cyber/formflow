# FormFlow (`v0.1.0`)

Open-source, multi-tenant form and approval workflow platform for government departments. A developer loads a JSON or YAML **Form Package** into **Schema Hub**; FormFlow validates it, compiles it into PostgreSQL tables with forced Row-Level Security (RLS), exposes generic REST + OpenAPI endpoints, renders the form UI, and runs sequential multi-level approval workflows with a hash-chained audit log.

> **Status & Scope:** `v0.1.0` delivers **MVP-A (Schema Hub)**. **Form Studio** (drag-and-drop builder, Indic label bundles, external data connectors) and advanced workflow routing (parallel/conditional/SLA escalation) are planned for MVP-B and MVP-C. This is a student project and is **not** NIC-approved or certified.

## Architecture (MVP-A)
- **PostgreSQL 16** is the only stateful service (`formflow_owner`, `formflow_ddl`, `formflow_app` roles; `ENABLE` + `FORCE ROW LEVEL SECURITY` on every tenant and generated `forms.*` table).
- **`packages/form-package-spec`** & **`packages/schema-compiler`**: Pure TypeScript (zero I/O) Form Package validator, safe/breaking diff classifier, and deterministic DDL/OpenAPI planner.
- **`packages/workflow-verifier`** & **`packages/workflow-engine`**: Pure TypeScript (zero I/O) static assignee-pool verifier and sequential 1..N state machine (return re-enters the **same** level).
- **`apps/api`**: NestJS + Kysely + Argon2id + RS256 JWT + rotating HttpOnly refresh cookies + generic runtime + SHA-256 hash-chained `audit_logs`.
- **`apps/web`**: React + Vite + Tailwind + Radix + CodeMirror 6 + RJSF + `i18next` (`en`), storing access tokens in memory only.

## Local Development Setup
Prerequisites: Node.js `>=20`, `pnpm@10.6.5`, Docker Desktop.

1. **Install dependencies & start PostgreSQL 16 (port `5433`):**
   ```powershell
   pnpm install
   docker compose up -d --wait
   ```
2. **Run migrations & seed fake demo tenants (`alpha`, `beta`):**
   ```powershell
   pnpm db:migrate
   pnpm seed
   ```
3. **Start API (`:3001`) and Web UI (`:5173`) in separate terminals:**
   ```powershell
   pnpm --filter @formflow/api start:dev
   pnpm --filter @formflow/web dev
   ```

### Demo Credentials (`tenantCode: alpha`, password: `DemoUser!2026`)
| Role | Email | Designation |
|---|---|---|
| `tenant_admin` | `admin@alpha.gov.example` | — |
| `officer` (Level 1) | `clerk@alpha.gov.example` | `CLERK` |
| `officer` (Level 2) | `tahsildar@alpha.gov.example` | `TAHSILDAR` |
| `applicant` | `applicant@alpha.gov.example` | — |

## Verification Commands
```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:int   # Requires Docker (Testcontainers PostgreSQL 16)
pnpm test:e2e   # Playwright + @axe-core/playwright against running stack
```

## Security, Privacy & Compliance Alignment
- **Tenant Isolation:** Derived strictly from verified JWT/session claims and enforced by transaction-local `set_config('app.current_tenant_id', $1, true)` + `FORCE ROW LEVEL SECURITY`.
- **Tamper-Evident Audit Log:** Per-tenant `SHA-256` hash chain (`GET /api/v1/audit/verify`).
- **Alignment:** Designed to support **DPDP Act 2023** data minimisation/masking practices and **GIGW 3.0 / WCAG 2.1 AA** accessibility practices (`axe-core` verified on main flows). No legal certification or approval is claimed.
