# Session prompts (copy, edit the TODOs, paste)

## Start any session
```
Read docs/STATUS.md and AGENTS.md. Load the skills that match this task.
Task: TODO(describe). Release scope: MVP-A only.
Plan first and wait for my approval. Write failing tests before code for compiler, RLS,
workflow, audit and auth work. If anything needs an out-of-scope feature, stop and ask.
```

## P0 kickoff (skeleton)
```
Phase P0. Load project-conventions, multitenancy-and-rls, identity-auth-rbac,
platform-interfaces. Plan, then after approval: create the pnpm monorepo layout from
project-conventions, Docker Compose with PostgreSQL 16 only, CI, Kysely migrator, core
tables (identities, tenants, memberships, departments, designations, audit_logs,
outbox, ref_counters), the three DB roles, the tenant-context helper, forced RLS, and
auth (argon2id, JWT, rotating refresh). First write the RLS and role tests and show them
failing. Verify the RJSF default JSON Schema draft against draft-07 and record the result
in docs/DECISIONS.md. Exit: the cross-tenant suite passes.
```

## P1 kickoff (compiler core)
```
Phase P1. Load form-package-spec, schema-compiler, testing-and-evaluation. Use the
test-writer agent first: fixtures for valid packages, every rejected construct, hostile
names, and safe/breaking diffs, with expected SQL plans and error lists. Then implement
packages/schema-compiler as a pure package until the goldens pass. No database access.
```

## Review before merge
```
Run the security-reviewer and scope-guard agents on this branch. Summarise findings in a
table. Do not fix anything yet; wait for my instructions.
```

## End a session
```
Run lint, typecheck and tests. Update docs/STATUS.md (done, next, blockers, session log),
docs/DECISIONS.md and docs/REQUIREMENTS.md. List what is untested and what you are unsure
about. Do not commit or push.
```

## Skill and context audit (monthly)
```
Show current context usage. For each skill in .claude/skills, tell me: its description
length, whether it triggered in recent work, and whether any skills overlap. Suggest merges
or deletions. Do not edit files.
```

## Test whether a skill triggers
```
I will describe tasks; before acting, say which skills you would load and why.
Task 1: "Add a column to the generated table when a field is added."
Task 2: "Make the approve button keyboard accessible."
Task 3: "Add Redis for caching lookups."
Expected: schema-compiler; ui-design-system; platform-interfaces (and a refusal to add Redis).
```
