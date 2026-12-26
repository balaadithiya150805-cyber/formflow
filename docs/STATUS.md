# Project status

_Update at the end of every working session. A new session (human or AI) should be able to
continue from this file alone._

**Last updated:** 2026-12-26 by Antigravity
**Current release:** MVP-A (Schema Hub platform core)
**Current phase:** P0 in progress (skeleton, migrations, RLS tests, and auth primitives ready; integration test run against Docker pending)

## Phase checklist
| Phase | Scope | Exit criterion | Status |
|---|---|---|---|
| P0 | Skeleton: monorepo, Docker Compose (Postgres), CI, core tables, tenant context, RLS, three DB roles, auth | Cross-tenant test suite passes | in progress |
| P1 | Form Package spec + compiler core | Golden-file tests: package in, exact SQL plan or errors out | not started |
| P2 | Apply, registry, dry run, approval gate | Upload creates real tables with forced RLS | not started |
| P3 | Generic runtime | A newly published form accepts submissions with no redeploy | not started |
| P4 | Schema Hub UI | Developer path works end to end in the browser | not started |
| P5 | Sequential workflow, inbox, timeline, audit chain | 1/2/3-level scenarios pass; chain verifies | not started |
| P6 | Hardening, docs, v0.1 tag | Release checklist in docs/GOVERNANCE.md done | not started |

## Next action
Run `pnpm test:int` with Docker Desktop running to verify `apps/api/test/rls.int.spec.ts` against PostgreSQL 16, add NestJS `AuthController` HTTP endpoints + refresh-token integration tests, and verify RJSF draft-07 schema parity.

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
| 2026-12-26 | Antigravity | Converted `.claude/skills` to `.agents/skills`, promoted kit to root, installed pnpm, scaffolded monorepo (`apps/api`, `apps/web`, 4 packages), added Docker Compose + CI, Kysely 001 core migration (3 roles, forced RLS, append-only audit trigger), `withTenantContext`, platform ports, Argon2id/JWT/RefreshToken/RBAC policy, and unit/RLS tests (`lint`, `typecheck`, `test`, `build` green) | `pnpm test:int` (Docker Testcontainers) not yet run; HTTP auth controller & RJSF draft-07 check pending |
| TODO | | Repository kit installed | |
