---
name: multitenancy-and-rls
description: Use when touching tenant context, Row-Level Security policies, database roles or grants, migrations, any Kysely query on tenant-owned data, cross-tenant behaviour, or platform-admin access. Load before writing any data-access code or migration. Tenant isolation is the single most important security property of this platform.
---

# Multi-tenancy and RLS

## Model
One shared PostgreSQL database. Every tenant-owned table has `tenant_id uuid NOT NULL`.
Isolation is enforced twice: application scoping AND database RLS (defence in depth).

## Roles
| Role | Rights | Used by |
|---|---|---|
| `formflow_owner` | owns tables, runs migrations | migration step only |
| `formflow_ddl` | CREATE in schema `forms` | compiler apply only |
| `formflow_app` | DML only, subject to RLS, no DDL, not table owner | runtime API |
Table owners bypass RLS unless `FORCE ROW LEVEL SECURITY` is set. Force it on every
tenant table, and never connect the API as the owner.

## Tenant context
- Tenant id is derived from the authenticated session. Never from body, query or headers
  supplied by the client.
- One helper wraps every request in a transaction and runs
  `SELECT set_config('app.current_tenant_id', $1, true)` (transaction-local).
- All data access goes through that helper. A Kysely instance that skips it is a bug.
  Lint or review for raw pool usage.
- Policy template for each table:
```sql
ALTER TABLE t ENABLE ROW LEVEL SECURITY;
ALTER TABLE t FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON t
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
```
- If the setting is missing, queries must return zero rows, not error into a bypass.

## Identity
Global `identities` table plus per-tenant `memberships`. Login does not need a tenant
first; after login the user selects or is resolved to a tenant, and the session carries it.

## Platform admin
Cross-tenant operations use an explicit, separate code path, are rare, and are audited.
Never give a normal role a bypass.

## Migrations
Core tables via the Kysely migrator under `formflow_owner`. Every migration adding a tenant
table includes RLS enable, force, policy and grants. Generated tables: see `schema-compiler`.

## Required tests (write first)
1. Query without a tenant filter inside tenant A returns only A rows.
2. No tenant setting -> zero rows.
3. Insert with a different `tenant_id` fails (WITH CHECK).
4. `formflow_app` cannot CREATE/ALTER/DROP.
5. API: tenant A user requesting tenant B's id gets 404, for every resource endpoint.
6. Every table in `forms` and every tenant table has RLS enabled and forced (catalog query).

## Anti-patterns
Trusting `tenant_id` from the client; pooled connections with a session-level `SET`;
connecting as owner "just for tests"; forgetting policies on child tables; 403 for
cross-tenant (leaks existence).
