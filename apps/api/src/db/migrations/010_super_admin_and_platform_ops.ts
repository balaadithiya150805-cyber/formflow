import { sql, type Kysely } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

const SUPER_ADMIN_ALL_TABLES = [
  'tenants',
  'tenant_subscriptions',
  'subscription_invoices',
  'service_requests',
] as const;

const SUPER_ADMIN_READ_TABLES = [
  'form_definitions',
  'submissions',
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  // 1. Allow 'super_admin' role in memberships CHECK constraint
  await sql`
    ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
    ALTER TABLE memberships ADD CONSTRAINT memberships_role_check
      CHECK (role IN ('super_admin', 'platform_admin', 'tenant_admin', 'officer', 'applicant'));
  `.execute(db);

  // 2. Allow 'manual_override' payment method for super-admin plan overrides
  await sql`
    ALTER TABLE subscription_invoices DROP CONSTRAINT IF EXISTS subscription_invoices_payment_method_check;
    ALTER TABLE subscription_invoices ADD CONSTRAINT subscription_invoices_payment_method_check
      CHECK (payment_method IN ('simulated_upi', 'simulated_card', 'free_tier', 'manual_override'));
  `.execute(db);

  // 3. Add admin_notes and updated_at to service_requests
  await sql`
    ALTER TABLE service_requests
      ADD COLUMN IF NOT EXISTS admin_notes text,
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
  `.execute(db);

  // 4. Explicit PERMISSIVE RLS policies strictly gated by app.is_super_admin = 'true'
  for (const table of SUPER_ADMIN_ALL_TABLES) {
    await sql.raw(`DROP POLICY IF EXISTS super_admin_access ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY super_admin_access ON ${table}
        AS PERMISSIVE FOR ALL
        USING (current_setting('app.is_super_admin', true) = 'true')
        WITH CHECK (current_setting('app.is_super_admin', true) = 'true')
    `).execute(db);
  }

  for (const table of SUPER_ADMIN_READ_TABLES) {
    await sql.raw(`DROP POLICY IF EXISTS super_admin_read ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY super_admin_read ON ${table}
        AS PERMISSIVE FOR SELECT
        USING (current_setting('app.is_super_admin', true) = 'true')
    `).execute(db);
  }

  // 5. Least-privilege grants for platform operations via formflow_app
  await safeRoleSql(db, 'GRANT UPDATE ON tenants TO formflow_app');
  await safeRoleSql(db, 'GRANT UPDATE ON subscription_plans TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await safeRoleSql(db, 'REVOKE UPDATE ON subscription_plans FROM formflow_app');
  await safeRoleSql(db, 'REVOKE UPDATE ON tenants FROM formflow_app');

  for (const table of SUPER_ADMIN_READ_TABLES) {
    await sql.raw(`DROP POLICY IF EXISTS super_admin_read ON ${table}`).execute(db);
  }
  for (const table of SUPER_ADMIN_ALL_TABLES) {
    await sql.raw(`DROP POLICY IF EXISTS super_admin_access ON ${table}`).execute(db);
  }

  await sql`
    ALTER TABLE service_requests
      DROP COLUMN IF EXISTS admin_notes,
      DROP COLUMN IF EXISTS updated_at;
  `.execute(db);
}
