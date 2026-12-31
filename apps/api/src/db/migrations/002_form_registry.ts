import { Kysely, sql } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

const REGISTRY_TABLES = [
  'form_definitions',
  'form_versions',
  'workflow_versions',
  'label_bundles',
  'route_registry',
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS form_definitions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      code varchar(16) NOT NULL,
      name varchar(120) NOT NULL,
      latest_version integer NOT NULL DEFAULT 1,
      latest_generation integer NOT NULL DEFAULT 1,
      status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS form_versions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      form_definition_id uuid NOT NULL REFERENCES form_definitions(id),
      version integer NOT NULL,
      generation integer NOT NULL,
      physical_table varchar(63) NOT NULL,
      form_schema jsonb NOT NULL,
      ui_schema jsonb NOT NULL,
      ir_json jsonb NOT NULL,
      diff_json jsonb NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'published' CHECK (status IN ('published')),
      published_by uuid NOT NULL REFERENCES identities(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, form_definition_id, version)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS workflow_versions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      form_version_id uuid NOT NULL REFERENCES form_versions(id),
      definition_json jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (form_version_id)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS label_bundles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      form_version_id uuid NOT NULL REFERENCES form_versions(id),
      lang varchar(16) NOT NULL,
      bundle_version integer NOT NULL DEFAULT 1,
      labels_json jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (form_version_id, lang, bundle_version)
    )
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS route_registry (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      form_version_id uuid NOT NULL REFERENCES form_versions(id),
      form_code varchar(16) NOT NULL,
      routes_json jsonb NOT NULL,
      openapi_json jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (form_version_id)
    )
  `.execute(db);

  for (const table of REGISTRY_TABLES) {
    await sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    `).execute(db);
  }

  // Runtime app role: read-only on registry tables
  await safeRoleSql(db, 'GRANT SELECT ON form_definitions, form_versions, workflow_versions, label_bundles, route_registry TO formflow_app');

  // Compiler DDL role: immutable registry inserts + form_definitions upsert + audit log append
  await safeRoleSql(db, 'GRANT USAGE ON SCHEMA public TO formflow_ddl');
  await safeRoleSql(db, 'GRANT SELECT ON tenants, identities, designations TO formflow_ddl');
  await safeRoleSql(db, 'GRANT REFERENCES (id) ON tenants, departments, designations TO formflow_ddl');
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON form_definitions TO formflow_ddl');
  await safeRoleSql(db, 'GRANT SELECT, INSERT ON form_versions, workflow_versions, label_bundles, route_registry, audit_logs TO formflow_ddl');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of [...REGISTRY_TABLES].reverse()) {
    await sql.raw(`DROP TABLE IF EXISTS ${table}`).execute(db);
  }
}
