# Changelog

## [0.1.0] - 2026-12-26 (MVP-A: Schema Hub)

### Added
- **Monorepo & Core Security (P0):** `pnpm` workspaces, PostgreSQL 16 Docker Compose, Kysely migrator, 3 least-privilege DB roles (`formflow_owner`, `formflow_ddl`, `formflow_app`), forced RLS on all tenant tables, Argon2id password hashing, RS256 JWT (`kid`), rotating HttpOnly refresh tokens with family-reuse revocation, and declarative RBAC policies.
- **Form Package Spec & Pure Compiler (P1):** `@formflow/form-package-spec` and pure zero-I/O `@formflow/schema-compiler` with 1 MB / depth-8 limits, strict Ajv `draft-07` validation, `x-storage`/`x-relation` allowlist, PostgreSQL reserved-word blocklist, safe/breaking diff classifier, and tenant-discriminated `forms.t_<hex8>_f_<code>_g<gen>` DDL generation (with child-table forced RLS).
- **Schema Hub Apply & Registry (P2):** Kysely registry tables (`form_definitions`, immutable `form_versions`, `workflow_versions`, `label_bundles` with `bundle_version`, `route_registry`), dry-run preview, advisory-locked single-transaction `formflow_ddl` publish, and tenant-scoped OpenAPI endpoint.
- **Generic Runtime (P3):** Single metadata-driven runtime for `/forms`, `/forms/:code/submissions`, `/forms/:code/records`, `/submissions/:id`, and `resubmit` bound to original `form_version_id`, with atomic `ref_counters`, tenant-safe `x-relation` checks, and `x-mask` field masking.
- **Schema Hub UI (P4):** React + Vite + Tailwind + Radix + CodeMirror 6 + RJSF (`customizeValidator` with `x-*` keywords) + `i18next` (`en`), in-memory-only JWT with single-flight `/auth/refresh`.
- **Sequential Workflow, Audit Verify & E2E (P5):** Pure `@formflow/workflow-verifier` (`E_NO_ASSIGNEE_LEVEL_k`) and `@formflow/workflow-engine` (return re-enters same level, no self-approval), `workflow_actions` migration, Officer Inbox UI, Applicant Resubmit UI, `GET /api/v1/audit/verify` tamper detection, and Playwright E2E + `@axe-core/playwright` WCAG 2.1 AA verification.
- **Hardening & Release (P6):** GitHub Actions CI pipeline, `pg_dump`/`psql` backup-restore integration test, `README.md`, and `CHANGELOG.md`.
