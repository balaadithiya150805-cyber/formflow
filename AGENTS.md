# FormFlow: Project Rules

Open-source, multi-tenant platform for government departments. A developer loads a
JSON Schema (a "Form Package"); the platform compiles it into database tables, an API
and a UI, then runs multi-level approval workflows on submissions.
This is a student project with a NIC (National Informatics Centre) mentor. It is NOT
NIC-approved or certified. Never write wording that claims certification.

## Names (use names, never "sector 1/2")
- **Schema Hub**: developer path. Upload Form Package, validate, preview plan, publish. Built FIRST.
- **Form Studio**: admin drag-and-drop builder, label editor, workflow designer. Built LATER.
- Both produce the same **Form Package**; one compiler, one runtime, one workflow engine.

## Current release: MVP-B — Phase P10A (Infra, Attachments & x-datasource Connectors)
In scope: MVP-A core + visual Form Studio builder, drafts, two-way sync, EN/TA/HI label bundles, compiler coverage gate, offline Noto Sans fonts, visual 1–N workflow designer, Redis cache, MinIO private attachments, and `x-datasource` connectors.
`@dnd-kit/*` is unlocked in `apps/web` for Form Studio.
Deferred until P10B: BullMQ, Mailpit workers, and Playwright PDF generation. Prisma remains permanently banned (PostgreSQL 16 + Kysely + `pg` only).
If a task needs an out-of-scope feature, STOP and tell the human.

## Stack (MVP-A)
TypeScript, pnpm workspaces, NestJS, PostgreSQL 16 (the ONLY stateful service), Kysely,
Ajv draft-07 strict, Zod, React + Vite + RJSF, Tailwind + Radix + Lucide, argon2id,
Jest, Supertest, Testcontainers, Playwright. Layout: see skill `project-conventions`.

## Commands (create in P0; keep them working)
`pnpm install` | `pnpm lint` | `pnpm typecheck` | `pnpm test` (unit) |
`pnpm test:int` (needs Docker) | `pnpm test:e2e` | `pnpm build` | `docker compose up`

## Global rules (non-negotiable)
1. Tenant comes from the session only, never from request body/params. RLS is forced.
2. No raw SQL, URLs or identifiers from clients or uploaded packages reach the database.
3. Returned submissions re-enter the SAME workflow level. One rule everywhere.
4. Published form/workflow versions are immutable. Changes create new versions.
5. Never store raw Aadhaar. Mask sensitive IDs in UI, logs and audit payloads.
6. No new dependency without a one-line reason in docs/DECISIONS.md. Pin exact versions.
7. Never invent metrics, benchmarks, approvals or compliance claims. Unmeasured = "TO BE MEASURED".
8. No department words (tender, crop, HOD) in code or schema. Examples live only in seed data.
9. Every endpoint authorises on the server. Hiding UI is not authorisation.
10. Do not read or write .env or secrets. Never use real citizen data; seed fake tenants only.

## Skill routing: load the skill BEFORE starting the task
| Task touches | Load skill |
|---|---|
| Any task, new package/file, API endpoint, dependency, docs | project-conventions |
| Package files, x-keywords, supported subset | form-package-spec |
| Compiler, DDL plan, apply, registry, diff | schema-compiler |
| Tenant context, RLS, DB roles, migrations | multitenancy-and-rls |
| Login, tokens, roles, permissions | identity-auth-rbac |
| Submission endpoints, revisions, reference numbers | generic-runtime |
| State machine, tasks, inbox, approve/reject/return | workflow-engine |
| Audit events, hash chain, verify | audit-log |
| Queue, files, cache, mail, events, password hashing ports | platform-interfaces |
| Input handling, secrets, PII, logging, compliance wording | security-and-privacy |
| Writing or reviewing tests, evaluation numbers | testing-and-evaluation |
| Any screen, component, copy, accessibility, translations | ui-design-system |
Later skills (not created yet) are listed in docs/later-skills.md.

## Session protocol
1. Read docs/STATUS.md. Plan first; wait for human approval before editing.
2. Write failing tests first for compiler, RLS, workflow, audit.
3. Stay inside the current release. Small commits, one concern each.
4. End: run lint, typecheck, tests; update docs/STATUS.md and docs/DECISIONS.md;
   summarise what changed and what you are unsure about. Never merge or push yourself.
Done means docs/DEFINITION-OF-DONE.md is satisfied.
