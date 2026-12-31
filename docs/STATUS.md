# Project status

_Update at the end of every working session. A new session (human or AI) should be able to
continue from this file alone._

**Last updated:** 2026-12-26 by Antigravity
**Current release:** MVP-B — Phase P10A complete
**Current phase:** P10A done — ready for P10B (BullMQ, Mailpit, QR PDFs & `/verify/:code`)

## Phase checklist
| Phase | Scope | Exit criterion | Status |
|---|---|---|---|
| P0 | Skeleton: monorepo, Docker Compose (Postgres), CI, core tables, tenant context, RLS, three DB roles, auth | Cross-tenant test suite passes | done |
| P1 | Form Package spec + compiler core | Golden-file tests: package in, exact SQL plan or errors out | done |
| P2 | Apply, registry, dry run, approval gate | Upload creates real tables with forced RLS | done |
| P3 | Generic runtime | A newly published form accepts submissions with no redeploy | done |
| P4 | Schema Hub UI | Developer path works end to end in the browser | done |
| P5 | Sequential workflow, inbox, timeline, audit chain | 1/2/3-level scenarios pass; chain verifies | done |
| P6 | Hardening, docs, v0.1 tag | Release checklist in docs/GOVERNANCE.md done | done |
| P7 | Form Studio: visual form builder, `form_drafts` CRUD, two-way JSON sync | Builder round-trips through compiler; drafts RLS-isolated | done |
| P8 | Multilingual labels (`en`, `ta`, `hi`), compiler coverage gate, offline Noto Sans fonts | Coverage gate blocks incomplete translations; independent `bundle_version` updates; `en/ta/hi` UI parity | done |
| P9 | Visual 1–N Workflow Designer & live active-officer binding | Drag-and-drop/keyboard 1–N level designer, live org-directory & `/workflow/verify` badges, two-way JSON sync | done |
| P10A | Infra (Redis, MinIO, Mailpit), `x-file` magic-byte attachments & Redis-cached `x-datasource` connectors | Private MinIO presigned downloads, anti-hijack binding, SSRF guard, Redis cache, filing-time `_snapshots` | done |

## Next action
Begin **Phase P10B**: BullMQ workers, Mailpit notifications, multilingual QR PDFs, and `/verify/:code`.

## Blockers and open questions for the NIC mentor
1. Where will the code be hosted (NIC GitLab / GitHub) and who owns it?
2. Any mandated stack, hosting environment or security review?
3. Is there an NIC policy on AI coding assistants? (see docs/AI-USAGE.md)
4. Is FIPS-validated cryptography required (affects password hashing)?
5. Are file attachments required in the first release?
6. Is Tamil required in MVP-A, or English first with the bundle structure ready?
7. Expected load (users, submissions per day) to settle sizing questions.
8. Handover plan after this batch graduates: who is the contact?

## Session log (newest first)
| Date | Who/tool | What was done | Unfinished / notes |
|---|---|---|---|
| 2026-12-26 | Antigravity | Completed Phase P10A (Infra, Attachments & `x-datasource`): expanded `docker-compose.yml` (Redis 7, MinIO, Mailpit), added `x-file` & `x-datasource` to pure packages, added `007_attachments_and_datasources` forced-RLS migration, built `MinioStorageService` + `AttachmentsService` (magic-byte check, sha256, 120s presigned `Content-Disposition: attachment`, anti-hijack binding), `RedisCacheService` (`lazyConnect`, `OnModuleDestroy`), `ssrf-guard.ts` (`dns.promises.lookup`, `redirect: 'error'`), `DatasourcesService` (`static_list`, `csv`, `rest`), wired `RuntimeFormsService` (`_snapshots` after Ajv validation), added `RjsfWidgets.tsx` + Studio Datasources tab + `en/ta/hi` keys, and verified `attachments.int.spec.ts`, `datasources.int.spec.ts`, and full suite | Ready for P10B |
| 2026-12-26 | Antigravity | Completed Phase P9 (Visual 1–N Workflow Designer): added `normalizeWorkflowLevels`/`reorderWorkflowLevels` and `workflow` two-way sync to `@formflow/form-schema-builder` (3/3 tests), extracted shared `org-directory.helper.ts`, added `GET /api/v1/studio/org-directory` and `POST /api/v1/studio/workflow/verify` in `apps/api/src/studio/`, added `workflow-studio.int.spec.ts` (9 suites, 22/22 integration tests passing), added `studio.workflow.*` keys across `en.json`/`ta.json`/`hi.json`, and replaced the static preset dropdown in `FormStudioPage.tsx` with the `@dnd-kit/sortable` 1–N Workflow Designer tab | Ready for P10 / MVP-B release review |
| 2026-12-26 | Antigravity | Completed Phase P8 (Multilingual Labels & Coverage Gate): added `extractRequiredLabelKeys`/`validateLabelCoverage` in `@formflow/form-package-spec`, compiler coverage gate in `@formflow/schema-compiler`, `languages`/`labels` in `@formflow/form-schema-builder`, `006_label_bundles_insert_grant` migration, `?lang=en|ta|hi` runtime + `PUT .../labels/:lang` (`pg_advisory_xact_lock`, `bundle_version + 1`), `labels.int.spec.ts`, `@fontsource/noto-sans*` (`OFL-1.1` `400`+`700`), `ta.json`/`hi.json` + `i18n-parity.spec.ts`, `AppShell` `EN | தமிழ் | हिन्दी` switcher, and Form Studio Translations matrix tab; `packages/* build`, `lint`, `typecheck`, `test`, `build`, `test:int` (8 suites, 19/19), and `test:e2e` (1/1) all passing | Ready for P9 visual workflow designer |
| 2026-12-26 | Antigravity | Completed Phase P7 (Form Studio): pure `@formflow/form-schema-builder` with `ui:order` preservation & compiler round-trip tests (2/2), `005_form_drafts` forced-RLS migration, `FormStudioController`/`Service` (`409` on duplicate code, `404` cross-tenant, audit logging), `studio-drafts.int.spec.ts`, and `FormStudioPage.tsx` (`@dnd-kit` + keyboard Move Up/Down + two-way CodeMirror sync + workflow presets); clean-checkout `packages/* build`, `lint`, `typecheck`, `test` (24/24), `build` passing | Verifying `pnpm test:int` |
| 2026-12-26 | Antigravity | Completed Phase P6: added `.nvmrc`, updated `.github/workflows/ci.yml` with `test:int` + Playwright E2E, wrote `README.md` & `CHANGELOG.md`, upgraded `vite` to `6.4.6` (0 critical `pnpm audit` issues), added `backup-restore.int.spec.ts` (`pg_dump`/`psql` inside Postgres 16 containers), and verified `lint`, `typecheck`, `test` (22/22), `build`, `test:int` (6 suites, 17/17), and `test:e2e` (1/1) | `git commit`, `git tag v0.1.0`, and `git push` left for human |
| 2026-12-26 | Antigravity | Completed Phase P5: pure `@formflow/workflow-verifier` (3/3) & `@formflow/workflow-engine` (2/2), `004_workflow_actions` migration, workflow publish gate (`E_NO_ASSIGNEE_LEVEL_k`), `WorkflowController` (`/tasks/inbox`, `/submissions/:id/actions`), `AuditController` (`/audit/verify`, `/audit/chain-head`), Officer Inbox & Applicant Resubmit UI (clearing `x-mask` fields), `workflow.int.spec.ts` + `audit.tamper.int.spec.ts` (16/16 integration tests passing), and Playwright E2E + `axe-core` WCAG 2.1 AA (`1 passed`) | Ready for P6 release checklist |
| 2026-12-26 | Antigravity | Completed Phase P4: wired `AppModule` + CORS + `seed.ts`, built `apps/web` (Tailwind v3 CSS tokens, `i18next` `en.json`, in-memory JWT + single-flight refresh, `AppShell`, `StateView`, `LoginPage`, `SchemaHubPage` with CodeMirror 6 + stale-preview guard + Radix Tabs/Dialogs + authenticated OpenAPI modal, `FormsCataloguePage`, `DynamicFormPage` with `customizeValidator` + label mapping, `SubmissionsPage`), added `rjsf-validator.spec.ts`, and verified `lint`, `typecheck`, `test`, and Vite/API `build` | Ready for P5 workflow & audit verification |
| 2026-12-26 | Antigravity | Completed Phase P3: added `003_runtime_submissions` migration, `x-mask` helper, generic `RuntimeFormsService`/`Controller` (cached Ajv strict validation, tenant-safe `x-relation` checks, atomic `ref_counters`, JSONB + typed parent/child rows, resubmit bound to original `form_version_id`), fixed `uuid` column type in `schema-compiler` for `x-relation` FKs, and verified `runtime.int.spec.ts` (13/13 integration tests + all unit/lint/typecheck/build passing) | Ready for P4 Schema Hub UI |
| 2026-12-26 | Antigravity | Completed Phase P2: added tenant-discriminated physical table names (`t_<hex8>_f_<code>_g<gen>`) with 63-byte check, Kysely `002_form_registry` migration (forced RLS + immutable grants + `bundle_version`), `appendAuditEventInTx`, `SchemaHubService`/`Controller`, and Testcontainers `apply.int.spec.ts` (10/10 integration tests + all unit/lint/typecheck/build passing) | Ready for P3 generic runtime |
| 2026-12-26 | Antigravity | Completed Phase P1: pure `@formflow/form-package-spec` (3/3 tests) and `@formflow/schema-compiler` (9/9 tests) with zero I/O, strict identifier & `x-relation` allowlists, child-table RLS DDL, safe/breaking diffing, and fault-injection suite; `lint`, `typecheck`, `test`, `build` green | Ready for P2 apply + registry |
| 2026-12-26 | Antigravity | Verified `pnpm test:int` (5/5 passed in `rls.int.spec.ts` against Testcontainers `postgres:16-alpine`); P0 exit criterion met | Audit-log `UPDATE`/`DELETE` test will be added in P5 (`audit.tamper.spec`) |
| TODO | | Repository kit installed | |
