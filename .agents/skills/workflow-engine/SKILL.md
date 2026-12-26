---
name: workflow-engine
description: Use when implementing or changing approval workflow behaviour - the state machine, levels, tasks, designation-based assignment, approve/reject/return, resubmission, officer inbox, applicant timeline, self-approval prevention, concurrency on task actions, or workflow definition validation. Load before editing packages/workflow-engine or any task-action endpoint.
---

# Workflow engine

Pure package `packages/workflow-engine`: `(definition, state, event) -> new state + effects`.
No database, no clock, no randomness inside. The API layer loads, calls, persists.

## MVP-A behaviour: sequential levels 1..N
States of a submission: `SUBMITTED -> IN_REVIEW(level k) -> APPROVED | REJECTED`, plus
`RETURNED` (waiting for applicant). Events: `SUBMIT`, `APPROVE`, `REJECT`, `RETURN`, `RESUBMIT`.

| From | Event | Guard | To |
|---|---|---|---|
| (none) | SUBMIT | valid data | IN_REVIEW level 1 |
| IN_REVIEW k | APPROVE | actor eligible for level k, actor != submitter | IN_REVIEW k+1, or APPROVED if k = N |
| IN_REVIEW k | REJECT | eligible, reason required | REJECTED (terminal) |
| IN_REVIEW k | RETURN | eligible, remarks required | RETURNED (remember level k) |
| RETURNED | RESUBMIT | actor is submitter, new revision valid | IN_REVIEW level k (SAME level) |
One rule everywhere: **return re-enters the same level**.

## Definition (workflow.json)
`levels[]`: `{ level, name, designationCode, departmentScope }`. Officers are resolved at
runtime to active memberships holding that designation, never to named users.
Publish check (MVP-A): at least one level; each designation exists; each has >= 1 eligible
active member in scope; submitter-approves-own is impossible by guard. Return structured
errors (`E_NO_ASSIGNEE_LEVEL_2`).

## Persistence and concurrency
- Task actions run in one transaction: `SELECT ... FOR UPDATE` on the task, verify it is still
  PENDING and for the expected level, apply, insert next task, audit, outbox. Idempotent: a
  repeated request with the same idempotency key returns the first result.
- A task is acted on once. Concurrent approvals of the same task: one wins, one gets 409.
- Persist the definition version used; submissions never switch workflow version mid-flight.
- Every transition emits an outbox event (`task.assigned`, `status.changed`,
  `approval.completed`). Consumers come later (notifications, letters).

## Inbox and timeline
Inbox: tasks WHERE designation + department match the officer AND status PENDING (partial
index). Timeline for applicants: ordered transitions with remarks; hide internal notes.

## NOT in MVP-A (do not build): parallel groups, JsonLogic routing, delegation, escalation.
Design the state shape so they can be added (tasks belong to a step; steps carry a policy
field), but write no code for them. They arrive in MVP-B with the verifier.

## Tests (write first): scenario matrix
1-level, 2-level, 3-level approve; reject at each level; return at each level then resubmit
returns to the same level; self-approval blocked; ineligible officer blocked; double-click
approve; concurrent approve; resubmit by non-submitter blocked; definition version pinned.

## Anti-patterns
Naming users in definitions; transitions without guards; side effects (email, queue) before
commit; mutable published definitions; business rules in controllers.
