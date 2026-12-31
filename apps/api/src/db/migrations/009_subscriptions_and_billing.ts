import { sql, type Kysely } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

const TENANT_BILLING_TABLES = [
  'tenant_subscriptions',
  'subscription_invoices',
  'service_requests',
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1`.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS subscription_plans (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code varchar(32) NOT NULL UNIQUE CHECK (code IN ('starter', 'growth', 'enterprise')),
      name varchar(80) NOT NULL,
      description text NOT NULL DEFAULT '',
      price_monthly_inr integer NOT NULL CHECK (price_monthly_inr >= 0),
      max_forms integer NOT NULL,
      max_submissions_per_month integer NOT NULL,
      max_approval_levels integer NOT NULL CHECK (max_approval_levels >= 1),
      custom_branding_enabled boolean NOT NULL DEFAULT false,
      priority_support boolean NOT NULL DEFAULT false,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS tenant_subscriptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      plan_id uuid NOT NULL REFERENCES subscription_plans(id),
      status varchar(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'trialing', 'past_due', 'cancelled')),
      billing_cycle varchar(16) NOT NULL DEFAULT 'monthly'
        CHECK (billing_cycle IN ('monthly', 'annual')),
      current_period_start timestamptz NOT NULL DEFAULT now(),
      current_period_end timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_active_subscription
      ON tenant_subscriptions (tenant_id)
      WHERE status IN ('active', 'trialing')
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS subscription_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      subscription_id uuid NOT NULL REFERENCES tenant_subscriptions(id),
      invoice_number varchar(32) NOT NULL UNIQUE,
      plan_code varchar(32) NOT NULL,
      plan_name varchar(80) NOT NULL,
      amount_inr integer NOT NULL CHECK (amount_inr >= 0),
      currency varchar(8) NOT NULL DEFAULT 'INR',
      status varchar(16) NOT NULL DEFAULT 'paid'
        CHECK (status IN ('paid', 'pending')),
      payment_method varchar(32) NOT NULL
        CHECK (payment_method IN ('simulated_upi', 'simulated_card', 'free_tier')),
      payment_reference varchar(64) NOT NULL,
      issued_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS service_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      requested_by_user_id uuid NOT NULL REFERENCES identities(id),
      service_type varchar(40) NOT NULL
        CHECK (service_type IN ('custom_form_digitization', 'workflow_setup', 'private_deployment', 'training')),
      title varchar(160) NOT NULL,
      details text NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted', 'in_review', 'scheduled', 'completed')),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  for (const table of TENANT_BILLING_TABLES) {
    await sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    `).execute(db);
  }

  // Least-privilege grants
  await safeRoleSql(db, 'GRANT SELECT ON subscription_plans TO formflow_app, formflow_ddl');
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON tenant_subscriptions TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT ON tenant_subscriptions TO formflow_ddl');
  await safeRoleSql(db, 'GRANT SELECT, INSERT ON subscription_invoices TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON service_requests TO formflow_app');
  await safeRoleSql(db, 'GRANT INSERT ON tenants TO formflow_app');
  await safeRoleSql(db, 'GRANT USAGE, SELECT ON SEQUENCE invoice_number_seq TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await safeRoleSql(db, 'REVOKE INSERT ON tenants FROM formflow_app');
  for (const table of [...TENANT_BILLING_TABLES].reverse()) {
    await sql.raw(`DROP TABLE IF EXISTS ${table}`).execute(db);
  }
  await sql`DROP TABLE IF EXISTS subscription_plans`.execute(db);
  await sql`DROP SEQUENCE IF EXISTS invoice_number_seq`.execute(db);
}
