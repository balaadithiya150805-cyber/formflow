---
name: generic-runtime
description: Use when building or changing the registry-driven form service that serves published forms without per-form code - submission endpoints, server-side validation, revisions, reference numbers, the JSONB record plus typed-table row, officer record queries, or applicant listings. Load before touching submission code or anything that reads generated tables at runtime.
---

# Generic runtime

One generic service reads the registry (form version, compiled Ajv validator, route
metadata). A new published form works with NO redeploy and NO new controller.

## Routes (generated metadata, served by generic handlers)
- `GET  /api/v1/forms` published catalogue for the tenant
- `GET  /api/v1/forms/:code/schema` schema + ui schema of the latest published version
- `POST /api/v1/forms/:code/submissions` create
- `GET  /api/v1/forms/:code/submissions/mine`
- `PUT  /api/v1/forms/:code/submissions/:id/resubmit` only when status RETURNED
- `GET  /api/v1/forms/:code/records` officers/admins; filters ONLY on whitelisted typed columns
- `GET  /api/v1/forms/:code/openapi.json`

## Submit (one transaction)
1. Authenticate, resolve tenant, authorise (applicant role, form published).
2. Validate with the compiled Ajv validator for the exact `form_version_id`. Client
   validation is UX only.
3. Allocate reference number from an atomic counter:
   `INSERT INTO ref_counters ... ON CONFLICT (tenant_id, form_code, year) DO UPDATE SET
   last_seq = ref_counters.last_seq + 1 RETURNING last_seq`. Never `COUNT(*)+1`.
4. Insert `submissions` row: immutable JSONB revision (`revision_no = 1`) bound to
   `form_version_id` and `workflow_version_id`.
5. Insert the typed row(s) in the generated table (queryable projection) and child rows.
6. Create the workflow instance at level 1 (see `workflow-engine`).
7. Append audit event; write outbox event. Commit. Only after commit may side effects run.

## Revisions
Each revision is immutable JSONB. Resubmission after RETURN adds `revision_no + 1`; the typed
row reflects the latest revision; history stays readable. Never UPDATE an old revision.

## Reads
- Mask sensitive fields (`x-mask`) in responses for everyone except where explicitly allowed.
- Filter parameters map to a whitelist built from the compiled model, then to bound parameters.
  No dynamic column names from the client.
- Pagination mandatory.

## Reserved for later
Snapshots of external lookups (MVP-C): keep the `data_snapshots` JSONB column on the
submission now but leave it empty.

## Tests
Submit valid/invalid; two concurrent submits get distinct sequential references; resubmit
creates a revision and keeps history; cross-tenant 404 on every route; applicant cannot read
another applicant's record; typed row and JSONB agree (consistency check).

## Anti-patterns
Per-form controllers; trusting client-side validation; writing JSONB and typed row in
separate transactions; reading arbitrary columns requested by the client.
