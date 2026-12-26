---
name: audit-log
description: Use when emitting audit events, implementing or changing the append-only hash-chained audit log, its verify endpoint, what gets recorded, or how audit data avoids personal data. Load whenever a state-changing action is added, because every such action must write an audit event in the same transaction.
---

# Audit log

## What is recorded
Every state change: login/logout, publish form/workflow, schema apply, submission, task
action (approve/reject/return), resubmission, role/membership change. Record who (identity,
tenant, role), what (action, entity type, entity id), when (UTC), and why (remarks/reason).

## Never record personal data values
Store ids, field NAMES changed, and hashes, not raw values. Sensitive IDs are masked. No
passwords, tokens or full documents. Diffs list keys, not contents.

## Chain
Per tenant sequence `seq_num` (gapless). Each row:
`curr_hash = SHA256( prev_hash || seq_num || tenant_id || actor_id || action || entity_type
|| entity_id || canonical_json(payload) || created_at )`.
Canonical JSON: sorted keys, no whitespace, UTF-8, ISO-8601 UTC timestamps. Put the
canonicalisation in one tested function.

## Writing
- In the SAME transaction as the change. If audit fails, the change rolls back.
- Chain writes are serialised per tenant (advisory lock on the tenant chain). This limits
  write throughput; measure it, report it, do not hide it.
- `formflow_app` has INSERT and SELECT only on `audit_logs`; a trigger raises on UPDATE and
  DELETE as a second line.

## Verify
`GET /api/v1/audit/verify` (tenant admin): recomputes the chain, returns first broken
`seq_num` or OK. Tested by tampering with one byte in a test database.

## Honest limits (state them in docs)
A database superuser could rewrite the entire chain. Detection of partial tampering is
real; protection against a full rewrite needs external anchoring (publish the chain head
somewhere the DBA cannot change). Anchoring is on the roadmap. Expose `GET .../chain-head`
now so it can be added. Wording: "tamper-evident", never "tamper-proof".

## Tests
Hash vectors for canonical JSON; sequential writes verify; tampered row detected at the
right seq; UPDATE/DELETE as app role fails; failed transaction leaves no audit row.

## Anti-patterns
Logging after commit; storing raw PII in payloads; gaps in sequence; multiple chain writers
without the lock; claiming tamper-proof.
