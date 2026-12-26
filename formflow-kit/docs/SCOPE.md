# Scope and release plan

Change control: scope changes are proposed here, discussed with the guide/mentor, then
recorded in DECISIONS.md. Nobody (human or AI) adds a feature from a later release silently.

## Names
Schema Hub = developer path (built first). Form Studio = admin builder (built later).
Both emit the same Form Package.

## MVP-A: Platform core (Schema Hub)
Tenants, users, designations, memberships; argon2id auth with rotating refresh tokens;
forced RLS and three DB roles; Form Package spec and compiler (tables, foreign keys, child
tables, safe/breaking diff); dry run, approval gate, apply, versioned registry; generic
runtime (submit, revisions, reference numbers, JSONB + typed rows); Schema Hub UI with
auto-generated form; sequential workflow (approve, reject, return to same level);
designation-based officer resolution; inbox and applicant timeline; in-app status;
append-only hash-chained audit log with verify endpoint.

## MVP-B: Workflow power
Parallel groups (ALL / ANY / QUORUM), JsonLogic conditional routing, delegation (one hop),
escalation with SLA timers (job queue on Postgres), full workflow verifier (reachability,
terminal path, assignee pools, join deadlocks, unsatisfiable quorum, condition coverage,
self-approval).

## MVP-C: Studio, languages, connectors
Form Studio (builder document with stable field ids, drag-and-drop with keyboard
alternative, label editor, workflow designer, Data model and Changes tabs); label bundles
(EN/TA/HI) versioned separately with coverage gate and locale conversions; data connectors
(Postgres, REST, CSV master tables), named parameterised lookups, encrypted credentials,
snapshots.

## Deferred (design hook exists, not built)
| Item | Hook left in place |
|---|---|
| PDF approval letter, QR, verification page | `approval.completed` event in outbox; `DocumentGenerator` interface |
| Email notifications | `Mailer` interface; notifications table |
| MySQL connector | connector adapter interface |
| Socket.IO live updates | notification API; polling used instead |
| Templates marketplace | Form Package is portable; example packages in repo |
| Automatic translation | label bundles; human-reviewed suggestions possible later |
| External audit anchoring | `chain-head` endpoint |
| `formctl` CLI | Schema Hub is API-first |
| Redis / BullMQ / MinIO / Kafka | interfaces in `platform-interfaces` skill |

## Cut order if time runs short
1. Studio workflow designer (edit workflow.json in the Hub instead)
2. Delegation 3. Conditional routing UI 4. Connectors beyond Postgres and CSV
5. Escalation auto-reassign (notify-only)
Never cut: compiler, generic runtime, RLS, audit chain, verifier checks that exist.
