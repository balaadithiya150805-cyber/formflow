---
name: schema-compiler
description: Use when writing or changing the schema compiler, DDL or migration planning, the table/column naming rules, the safe-versus-breaking diff classifier, the dry-run/approval/apply publish steps, the form registry, or per-form route and OpenAPI generation. Load before touching packages/schema-compiler or any code that creates or alters generated tables. This is the riskiest component; be strict.
---

# Schema compiler

Pure TypeScript package `packages/schema-compiler`. No I/O. Input: a Form Package plus the
previous published model (or none). Output: errors OR a Publish Plan.

## Pipeline (each step is a gate; collect all errors, then stop)
1. Parse with size/depth limits (see `form-package-spec`).
2. Validate against draft-07 meta-schema, Ajv strict, all `x-` keywords registered.
3. Supported-subset check (reject unsupported constructs with JSON-path errors).
4. Build the internal model (IR): fields with stable ids, types, relations, child groups.
5. Identifier whitelist and collision check.
6. Diff against previous version; classify each change safe or breaking.
7. Publish gates: workflow checks (levels have designations, terminal path exists), later
   label coverage. Failures block publish with specific codes.
8. Produce the plan: DDL statements, route metadata, per-form OpenAPI fragment.
Apply (in `apps/api`, not in the pure package): dry run, human approval, apply, register.

## Identifier rules (injection-proof by construction)
- Form code: `^[a-z0-9]{1,12}$` (lowercased). Field key: `^[a-z][a-z0-9_]{0,40}$`.
- Table: `f_<formcode>_g<generation>`. Child: `f_<formcode>_g<generation>_<group>`.
- Column: `c_<fieldkey>`. System columns have no `c_` prefix: `id`, `tenant_id`,
  `submission_id`, `revision_no`, `created_at`. A field named like a system column is an error.
- Reject reserved SQL words (keep a list in `references/reserved-words.md`, create it in P1).
- Always quote identifiers in generated SQL. Never interpolate package text into SQL.
- Generated tables live in schema `forms`, never `public`.

## Types
string -> `varchar(n)` (n from maxLength or `x-storage`, default 255); number ->
`numeric(p,s)` (default 14,2); integer -> `integer`; boolean -> `boolean`; date -> `date`;
date-time -> `timestamptz`; enum -> `text` + CHECK; group -> child table with
`parent_id uuid REFERENCES parent(id) ON DELETE CASCADE`. `required` -> NOT NULL.

## Safe vs breaking
| Change | Class | Action |
|---|---|---|
| Add optional field | safe | `ADD COLUMN` |
| Add required field | breaking unless default given | new generation |
| Widen length / precision | safe | `ALTER COLUMN TYPE` |
| Narrow, change type, remove field | breaking | new generation, old data untouched |
| Add enum value | safe | replace CHECK |
| Remove enum value | breaking | new generation |
Rename is a remove plus add unless field ids prove otherwise. Label-only changes never
touch tables.

## Apply rules (apps/api)
- Advisory lock per form; `SET LOCAL lock_timeout`; one transaction (DDL is transactional).
- Dry run first: run the plan in a transaction and ROLL BACK; show plan to the human.
- Use role `formflow_ddl` only here. After creating a table: enable AND force RLS, create
  the tenant policy, `GRANT` DML to `formflow_app`. Test that every generated table has RLS.
- Registry write (form version, workflow version, routes, OpenAPI) in the same transaction.
- Published versions are immutable. Fix forward with a new version.

## Verify
- Golden files: `fixtures/<case>/package.json` -> `expected.plan.sql` + `expected.errors.json`.
  Update goldens only with human review of the diff.
- Property test: builder doc -> schema -> internal model round trip is lossless (Studio phase).
- Hostile inputs: deep nesting, huge files, reserved words, duplicate columns, unicode
  lookalikes in keys, SQL fragments as field names. All rejected, none reach SQL.
- Integration: a published package yields tables, with RLS forced, queryable only via tenant.

## Anti-patterns
Per-form code generation or redeploys; accepting identifiers from the package; applying
without a dry run; two publishes of one form at once; changing a published table silently.
