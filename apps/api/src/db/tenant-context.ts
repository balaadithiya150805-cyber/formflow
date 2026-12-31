import { Kysely, Transaction, sql } from 'kysely';
import type { Database } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Wraps every tenant-scoped database operation in a transaction with a
 * transaction-local `app.current_tenant_id` setting so PostgreSQL RLS
 * enforces isolation even if a query omits a WHERE clause.
 */
export async function withTenantContext<T>(
  db: Kysely<Database>,
  tenantId: string,
  fn: (trx: Transaction<Database>) => Promise<T>,
): Promise<T> {
  if (!UUID_RE.test(tenantId)) {
    throw new Error('Invalid tenantId format');
  }

  return db.transaction().execute(async (trx) => {
    await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`.execute(trx);
    return fn(trx);
  });
}

/**
 * Wraps platform-level super_admin operations in a transaction with
 * transaction-local `app.is_super_admin = 'true'` so cross-tenant RLS
 * policies apply ONLY inside explicitly authorized SuperAdminService methods.
 */
export async function withSuperAdminContext<T>(
  db: Kysely<Database>,
  fn: (trx: Transaction<Database>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`SELECT set_config('app.is_super_admin', 'true', true)`.execute(trx);
    return fn(trx);
  });
}
