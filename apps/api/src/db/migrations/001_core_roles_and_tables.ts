import { Kysely, sql } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

const TENANT_TABLES = [
  'departments',
  'designations',
  'memberships',
  'refresh_tokens',
  'audit_logs',
  'outbox',
  'ref_counters',
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`.execute(db);
  await sql`CREATE SCHEMA IF NOT EXISTS forms`.execute(db);

  // Create least-privilege database roles (idempotent)
  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'formflow_owner') THEN
        CREATE ROLE formflow_owner NOSUPERUSER NOCREATEDB NOCREATEROLE NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'formflow_ddl') THEN
        CREATE ROLE formflow_ddl NOSUPERUSER NOCREATEDB NOCREATEROLE LOGIN PASSWORD 'dev_ddl_pw';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'formflow_app') THEN
        CREATE ROLE formflow_app NOSUPERUSER NOCREATEDB NOCREATEROLE LOGIN PASSWORD 'dev_app_pw';
      END IF;
    EXCEPTION
      WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipping role creation on managed Postgres without CREATEROLE privilege';
    END
    $$;
  `.execute(db);

  await safeRoleSql(db, 'GRANT USAGE, CREATE ON SCHEMA forms TO formflow_ddl');
  await safeRoleSql(db, 'GRANT USAGE ON SCHEMA public, forms TO formflow_app');

  await sql`
    CREATE TABLE IF NOT EXISTS tenants (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code varchar(32) NOT NULL UNIQUE,
      name varchar(120) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS identities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email varchar(255) NOT NULL UNIQUE,
      password_hash text NOT NULL,
      display_name varchar(120) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'locked', 'disabled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS departments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      code varchar(32) NOT NULL,
      name varchar(120) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS designations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      code varchar(32) NOT NULL,
      name varchar(120) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS memberships (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      identity_id uuid NOT NULL REFERENCES identities(id),
      role varchar(32) NOT NULL CHECK (role IN ('platform_admin', 'tenant_admin', 'officer', 'applicant')),
      department_id uuid REFERENCES departments(id),
      designation_id uuid REFERENCES designations(id),
      status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, identity_id, role, department_id, designation_id)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      identity_id uuid NOT NULL REFERENCES identities(id),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      family_id uuid NOT NULL,
      token_hash text NOT NULL UNIQUE,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      seq_num bigint NOT NULL,
      actor_id uuid NOT NULL,
      actor_role varchar(32) NOT NULL,
      action varchar(64) NOT NULL,
      entity_type varchar(64) NOT NULL,
      entity_id varchar(128) NOT NULL,
      payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      prev_hash char(64) NOT NULL,
      curr_hash char(64) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, seq_num)
    )
  `.execute(db);

  // Append-only enforcement trigger on audit_logs
  await sql`
    CREATE OR REPLACE FUNCTION prevent_audit_mutation()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs is append-only: % is forbidden', TG_OP;
    END;
    $$ LANGUAGE plpgsql;
  `.execute(db);

  await sql`
    DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
    CREATE TRIGGER trg_audit_logs_immutable
      BEFORE UPDATE OR DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS outbox (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      type varchar(64) NOT NULL,
      payload jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      processed_at timestamptz
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS ref_counters (
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      form_code varchar(16) NOT NULL,
      year integer NOT NULL,
      last_seq integer NOT NULL DEFAULT 0,
      PRIMARY KEY (tenant_id, form_code, year)
    )
  `.execute(db);

  // Enable and FORCE RLS on all tenant-owned tables
  for (const table of TENANT_TABLES) {
    await sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    `).execute(db);
  }

  // Tenants table RLS: allow directory lookup on SELECT, restrict mutations to current tenant
  await sql`ALTER TABLE tenants ENABLE ROW LEVEL SECURITY`.execute(db);
  await sql`ALTER TABLE tenants FORCE ROW LEVEL SECURITY`.execute(db);
  await sql`DROP POLICY IF EXISTS tenant_self ON tenants`.execute(db);
  await sql`DROP POLICY IF EXISTS tenant_select ON tenants`.execute(db);
  await sql`CREATE POLICY tenant_select ON tenants FOR SELECT USING (true)`.execute(db);
  await sql`
    CREATE POLICY tenant_self ON tenants
      FOR ALL
      USING (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      WITH CHECK (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  `.execute(db);

  // Least-privilege grants for formflow_app
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON identities TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT ON tenants TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE, DELETE ON departments, designations, memberships, refresh_tokens, outbox, ref_counters TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT, INSERT ON audit_logs TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs`.execute(db);
  await sql`DROP FUNCTION IF EXISTS prevent_audit_mutation()`.execute(db);
  for (const table of [...TENANT_TABLES].reverse()) {
    await sql.raw(`DROP TABLE IF EXISTS ${table}`).execute(db);
  }
  await sql`DROP TABLE IF EXISTS identities`.execute(db);
  await sql`DROP TABLE IF EXISTS tenants`.execute(db);
  await sql`DROP SCHEMA IF EXISTS forms`.execute(db);
}
