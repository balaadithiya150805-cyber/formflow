# Project governance

Lightweight process suited to a student team working with a government mentor. Adjust to
NIC's actual requirements once known (see open questions in STATUS.md).

## Roles
| Role | Who | Responsibility |
|---|---|---|
| Mentor / product owner | TODO(NIC contact) | Priorities, acceptance, deployment constraints |
| Academic guide | TODO | Project review, report |
| Tech lead | TODO(team) | Architecture decisions, final merge authority |
| Developers | TODO(team) | Implementation, tests, reviews |
| Release manager (rotating) | TODO | Runs release checklist |

## Working agreements
- One branch per task (`feat/<phase>-<topic>`); pull request with description, test evidence
  and docs updates. At least one human reviewer who did not write the change.
- Nobody merges their own change. AI tools never merge or push.
- Decisions that affect architecture, scope, security or dependencies get a row in
  docs/DECISIONS.md before merge.
- Scope changes follow docs/SCOPE.md change control and need mentor/guide agreement.
- Defects found in review are fixed or recorded in docs/RISKS.md.

## Versioning and releases
Semantic versions (`v0.1.0` = MVP-A). Each release has: tag, CHANGELOG entry, migration
notes, known limitations, demo script, seeded demo tenants.

Release checklist:
1. All phase exit criteria met; docs/REQUIREMENTS.md updated
2. `pnpm lint typecheck test test:int test:e2e` green in CI on a clean checkout
3. `docker compose up` works from the README on a fresh machine
4. Security checklist (security-and-privacy skill) completed and recorded
5. `pnpm audit` reviewed; licences checked; dependency register current
6. Backup and restore of the database tested once
7. README, CONTRIBUTING, SECURITY.md accurate; no certification claims
8. Mentor demo done and feedback logged

## Environments
Local (Docker Compose, seeded fake tenants) -> CI -> staging/sandbox (NIC provided, TBD)
-> production (department deployment, TBD). No real citizen data outside production.

## Data handling
Fake data only in development and tests. No secrets in the repository. Backups and
retention per the deploying department's policy (document recommendations, do not state
legal requirements from memory).

## Open-source
Licence: Apache-2.0 (confirm with mentor). Contributions follow CONTRIBUTING.md.
Security issues follow SECURITY.md. Ownership and hosting: pending NIC answer.

## Handover
Maintain STATUS.md, DECISIONS.md, skills and tests so a new team can continue. Before a
batch leaves: handover meeting, walkthrough recording, issue backlog grouped by release.
