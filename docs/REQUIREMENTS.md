# Requirements and traceability

Every requirement maps to a phase and at least one test. Update status when a test exists
and passes. A requirement without a test is not "done".

| ID | Requirement | Release/Phase | Verifying test | Status |
|---|---|---|---|---|
| RQ-01 | Tenant data is isolated; cross-tenant access returns 404 | MVP-A / P0 | rls.spec, tenant-404.spec | passing (RLS DB suite; HTTP 404 per-resource in P2/P3) |
| RQ-02 | App role cannot run DDL; compiler role can only in schema `forms` | MVP-A / P0 | roles.spec | passing (`rls.int.spec.ts`) |
| RQ-03 | Passwords hashed with argon2id; refresh tokens rotate; reuse revokes family | MVP-A / P0 | auth.spec | passing (`auth.spec.ts`, `auth-http.spec.ts`) |
| RQ-04 | Form Package validates against supported subset with JSON-path errors | MVP-A / P1 | compiler goldens | passing (`spec.spec.ts`, `compiler.spec.ts`) |
| RQ-05 | Generated identifiers come only from the whitelist; hostile names rejected | MVP-A / P1 | compiler hostile.spec | passing (`compiler.spec.ts`) |
| RQ-06 | Diff classifies changes safe or breaking | MVP-A / P1 | diff goldens | passing (`compiler.spec.ts`) |
| RQ-07 | Publish runs dry run, requires approval, applies in one transaction | MVP-A / P2 | apply.int.spec | passing (`apply.int.spec.ts`) |
| RQ-08 | Every generated table has RLS enabled and forced | MVP-A / P2 | rls-catalog.spec | passing (`apply.int.spec.ts`) |
| RQ-09 | Published form accepts submissions with no redeploy | MVP-A / P3 | runtime.int.spec | passing (`runtime.int.spec.ts`) |
| RQ-10 | Reference numbers are unique under concurrency | MVP-A / P3 | refnum.concurrency.spec | passing (`runtime.int.spec.ts`) |
| RQ-11 | Resubmission creates an immutable new revision | MVP-A / P3 | revision.spec | passing (`runtime.int.spec.ts`) |
| RQ-12 | Sequential 1..N approval with approve, reject, return | MVP-A / P5 | workflow scenario matrix | passing (`engine.spec.ts`, `workflow.int.spec.ts`) |
| RQ-13 | Return re-enters the same level | MVP-A / P5 | workflow.return.spec | passing (`workflow.int.spec.ts`, `mvp-a.spec.ts`) |
| RQ-14 | Submitter cannot approve own submission | MVP-A / P5 | workflow.sod.spec | passing (`workflow.int.spec.ts`) |
| RQ-15 | Officer sees only current-level tasks for own designation and department | MVP-A / P5 | inbox.spec | passing (`workflow.int.spec.ts`) |
| RQ-16 | Audit chain detects tampering | MVP-A / P5 | audit.tamper.spec | passing (`audit.tamper.int.spec.ts`) |
| RQ-17 | UI meets WCAG 2.1 AA on main screens (axe) | MVP-A / P6 | e2e a11y | passing (`mvp-a.spec.ts` via `@axe-core/playwright`) |
| RQ-18 | Parallel, conditional, delegation, escalation | MVP-B | TODO | deferred |
| RQ-19 | Studio, labels, connectors | MVP-C | TODO | deferred |
