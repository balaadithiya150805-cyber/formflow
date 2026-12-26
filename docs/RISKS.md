# Risk register

Review at the start of each phase. Likelihood and impact: L/M/H.

| ID | Risk | L | I | Mitigation | Owner |
|---|---|---|---|---|---|
| R-01 | Cross-tenant data leak through a missing filter or owner-role connection | M | H | Forced RLS, non-owner app role, mandatory isolation tests, catalog test for RLS on every table | TODO |
| R-02 | Compiler bug produces wrong or unsafe DDL | M | H | Pure package, golden files, hostile-input tests, dry run + human approval gate | TODO |
| R-03 | Scope creep (long project, many ideas) | H | H | SCOPE.md change control, scope-guard agent, cut order | TODO |
| R-04 | Table growth (forms x generations x tenants) strains the catalog | M | M | Document limit, additive ALTERs, archive plan; measure | TODO |
| R-05 | Audit chain contention limits throughput | M | M | Per-tenant lock, measure, report honestly | TODO |
| R-06 | RJSF and Ajv draft mismatch | M | M | Verify in P0; golden test renders a sample | TODO |
| R-07 | AI-generated code contains subtle flaws | H | M | Tests first, security-reviewer, human review of every diff, no auto-merge | TODO |
| R-08 | Team members leave; knowledge lost | M | H | STATUS.md, DECISIONS.md, skills in repo, handover plan with NIC | TODO |
| R-09 | NIC deployment constraints conflict with stack | M | M | Ask mentor early; adapters behind interfaces | TODO |
| R-10 | Overclaiming compliance or performance | M | H | security-and-privacy wording rules; EVALUATION-LOG gate | TODO |
| R-11 | DDL locks block live traffic during publish | L | H | lock_timeout, advisory lock, off-peak publish, test under load | TODO |
| R-12 | Sensitive data exposure in logs or audit | M | H | Redaction, masking, tests that grep logs for fixtures | TODO |
