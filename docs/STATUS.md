# Project status

_Update at the end of every working session. A new session (human or AI) should be able to
continue from this file alone._

**Last updated:** 2026-12-26 by Antigravity
**Current release:** MVP-A (Schema Hub platform core)
**Current phase:** P3 done — ready for P4 (Schema Hub UI)

## Phase checklist
| Phase | Scope | Exit criterion | Status |
|---|---|---|---|
| P0 | Skeleton: monorepo, Docker Compose (Postgres), CI, core tables, tenant context, RLS, three DB roles, auth | Cross-tenant test suite passes | done |
| P1 | Form Package spec + compiler core | Golden-file tests: package in, exact SQL plan or errors out | done |
| P2 | Apply, registry, dry run, approval gate | Upload creates real tables with forced RLS | done |
| P3 | Generic runtime | A newly published form accepts submissions with no redeploy | done |
| P4 | Schema Hub UI | Developer path works end to end in the browser | not started |
| P5 | Sequential workflow, inbox, timeline, audit chain | 1/2/3-level scenarios pass; chain verifies | not started |
| P6 | Hardening, docs, v0.1 tag | Release checklist in docs/GOVERNANCE.md done | not started |

## Next action
Begin **Phase P4**: implement `apps/web` Schema Hub UI and generated RJSF form pages following `ui-design-system`.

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
| 2026-12-26 | Antigravity | Completed Phase P3: added `003_runtime_submissions` migration, `x-mask` helper, generic `RuntimeFormsService`/`Controller` (cached Ajv strict validation, tenant-safe `x-relation` checks, atomic `ref_counters`, JSONB + typed parent/child rows, resubmit bound to original `form_version_id`), fixed `uuid` column type in `schema-compiler` for `x-relation` FKs, and verified `runtime.int.spec.ts` (13/13 integration tests + all unit/lint/typecheck/build passing) | Ready for P4 Schema Hub UI |
| 2026-12-26 | Antigravity | Completed Phase P2: added tenant-discriminated physical table names (`t_<hex8>_f_<code>_g<gen>`) with 63-byte check, Kysely `002_form_registry` migration (forced RLS + immutable grants + `bundle_version`), `appendAuditEventInTx`, `SchemaHubService`/`Controller`, and Testcontainers `apply.int.spec.ts` (10/10 integration tests + all unit/lint/typecheck/build passing) | Ready for P3 generic runtime |
| 2026-12-26 | Antigravity | Completed Phase P1: pure `@formflow/form-package-spec` (3/3 tests) and `@formflow/schema-compiler` (9/9 tests) with zero I/O, strict identifier & `x-relation` allowlists, child-table RLS DDL, safe/breaking diffing, and fault-injection suite; `lint`, `typecheck`, `test`, `build` green | Ready for P2 apply + registry |
| 2026-12-26 | Antigravity | Verified `pnpm test:int` (5/5 passed in `rls.int.spec.ts` against Testcontainers `postgres:16-alpine`); P0 exit criterion met | Audit-log `UPDATE`/`DELETE` test will be added in P5 (`audit.tamper.spec`) |
| TODO | | Repository kit installed | |
