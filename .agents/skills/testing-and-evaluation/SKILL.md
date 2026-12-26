---
name: testing-and-evaluation
description: Use when writing, running or reviewing tests, setting up Testcontainers or CI, creating fixtures or golden files, designing fault-injection or load tests, or reporting measured results for the project report. Load before implementing the compiler, RLS, workflow or audit code (tests come first there) and before writing any number into a document.
---

# Testing and evaluation

## Layers
- Unit (Jest): pure packages `schema-compiler`, `workflow-engine`, `form-package-spec`.
- Integration (Jest + Supertest + Testcontainers Postgres): real database, real RLS, real
  DDL. Do not mock Postgres for isolation or migration tests; a mock proves nothing here.
- E2E (Playwright): upload package -> compile preview -> publish -> submit -> approve.
- Accessibility: axe-core in E2E on main screens.
If CI cannot run Docker, use a Postgres service container and note it in DECISIONS.md.

## Tests written BEFORE code
1. Compiler golden files (package in, SQL plan or error list out).
2. RLS suite (see `multitenancy-and-rls`).
3. Workflow scenario matrix (see `workflow-engine`).
4. Audit chain verification and tamper detection.
5. Auth: token rotation, role/endpoint matrix.

## Fixtures
Seeded fake tenants (two departments with different forms and officers). No real data. Keep
example packages in `fixtures/` and reuse them across compiler, runtime and E2E tests.

## Hostile and fault-injection tests
Compiler: deep nesting, huge files, reserved words, collisions, SQL in keys, unicode
lookalikes, unsupported constructs. Workflow (MVP-B verifier): inject known faults you did
not design yourself, ask a teammate to craft some, and report both sets separately.

## Concurrency
Parallel submits (reference numbers unique, gapless per scope), double-click approve,
concurrent publish of one form (advisory lock), concurrent audit writes (chain intact).

## Reporting results honestly
- Record every measurement in docs/EVALUATION-LOG.md with date, commit, environment,
  method, raw result. A number without an entry does not appear in any document.
- Targets are targets. Write "TO BE MEASURED" until a real run exists.
- Report limits (audit write serialisation, table growth per form generation).
- Never tune tests to pass by loosening assertions; fix the code or record the limit.

## Commands
`pnpm test` | `pnpm test:int` | `pnpm test:e2e` | `pnpm test -- --coverage`.
Report failures with the first failing assertion, not a paragraph of speculation.
