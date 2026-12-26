# Skills to add later (do NOT create now; each skill costs context)

Create each skill only when its phase begins. Use the same format as the existing skills:
`name` equals folder, a "Use when..." description, short body, verification commands.

| Skill | Create when | Covers |
|---|---|---|
| workflow-verifier | MVP-B start | Reachability, cycles, join deadlocks, quorum, assignee pools, condition coverage; fault-injection design |
| workflow-advanced | MVP-B start | Parallel groups, JsonLogic routing, delegation, escalation, SLA timers, job idempotency |
| form-studio-builder | MVP-C start | Builder document with stable field ids, JSON Schema generation, round-trip tests, dnd-kit with keyboard alternative |
| labels-and-i18n | MVP-C start | Label bundles, coverage gate, locale formatting, Indic fonts, placeholder substitution |
| data-connectors | MVP-C start | Adapter interface, registry, named lookups, encrypted credentials, SSRF, caching, snapshots |
| oss-release | Before v0.1 tag | README quickstart, CONTRIBUTING tutorials, SECURITY.md, issue templates, seeded demo, changelog |
| report-support | Report writing | Keeping ARCHITECTURE, DECISIONS and evaluation log consistent with the report, without overclaiming |

Skill hygiene: keep descriptions specific; merge skills that always load together; delete
skills that never trigger; measure context use at session start.
