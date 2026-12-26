---
name: project-conventions
description: Use at the start of ANY task in this repo, and whenever creating a package or file, adding an API endpoint, adding a dependency, naming things, or updating docs. Covers repo layout, naming, API conventions, dependency and licence policy, and the end-of-task docs protocol. Load this first even for small changes.
---

# Project conventions

## Layout (pnpm workspaces)
```
apps/api        NestJS: auth, tenants, hub endpoints, generic form service, workflow, audit
apps/web        React + Vite: login, Schema Hub, generated form pages, inbox, timeline
packages/form-package-spec   types + x-keyword definitions
packages/schema-compiler     PURE pipeline, no I/O
packages/workflow-engine     PURE state machine
packages/shared              small shared types only
docs/                        STATUS, SCOPE, DECISIONS, RISKS, REQUIREMENTS, ...
```
Pure packages must not import Nest, Kysely, pg, fs, or fetch. Keep them testable in isolation.

## Naming
- Product names: **Schema Hub**, **Form Studio**. Never "sector 1/2" in code or docs.
- TypeScript strict. No `any` without a comment explaining why.
- DB: snake_case. Generated tables/columns follow skill `schema-compiler`.
- No department words in code (tender, crop, HOD). Seeds and examples only.

## API conventions
- Base path `/api/v1`. Zod DTO validation on every input. Max body size set explicitly.
- Error body: `{ "code": "E_...", "message": "...", "details": [...], "traceId": "..." }`.
  Codes are stable strings; messages are for humans.
- Pagination: cursor-based, default limit 50, max 200.
- Cross-tenant or not-owned resource returns 404, not 403.
- Every endpoint: authenticate, resolve tenant from session, authorise (role + attributes).
- Document endpoints with OpenAPI decorators; keep Swagger current.

## Dependency and licence policy
- Before adding a dependency: is it needed now (current release)? Is there a platform
  interface or standard library alternative? Add one line to docs/DECISIONS.md:
  `package@version | licence | why needed | alternative considered`.
- Allowed licences: MIT, Apache-2.0, BSD, ISC. Flag anything else (GPL, AGPL, SSPL, BUSL,
  unknown) to the human BEFORE installing.
- Pin exact versions. Commit the lockfile. Run `pnpm audit` and report findings.
- Do not add Redis, BullMQ, MinIO, Kafka or similar in MVP-A. Use `platform-interfaces`.

## Git
- Branch per task: `feat/<phase>-<topic>`. Conventional commits. Small, reviewable.
- You never merge or push. The human reviews every diff.

## End-of-task protocol
1. `pnpm lint && pnpm typecheck && pnpm test` (and `test:int` if DB code changed).
2. Update docs/STATUS.md (done / next / blockers) and docs/DECISIONS.md (new decisions).
3. If a requirement was implemented or tested, update docs/REQUIREMENTS.md.
4. Summarise: what changed, what is untested, what you are unsure about.

## Anti-patterns
- Editing AGENTS.md mid-session (breaks context caching, confuses the plan).
- Building features from a later release "while here".
- Silent scope changes. Propose in docs/SCOPE.md and ask first.
