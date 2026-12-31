import { sql, type Kysely } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

const P10A_TABLES = ['submission_attachments', 'datasource_definitions'] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS submission_attachments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      submission_id uuid REFERENCES submissions(id),
      form_code varchar(16) NOT NULL,
      field_key varchar(64) NOT NULL,
      storage_key varchar(255) NOT NULL,
      original_filename varchar(255) NOT NULL,
      mime_type varchar(64) NOT NULL,
      size_bytes integer NOT NULL,
      sha256_hex char(64) NOT NULL,
      uploaded_by uuid NOT NULL REFERENCES identities(id),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_attachments_submission
      ON submission_attachments (tenant_id, submission_id)
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS datasource_definitions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      code varchar(16) NOT NULL,
      name varchar(120) NOT NULL,
      kind varchar(24) NOT NULL CHECK (kind IN ('static_list', 'csv', 'rest')),
      config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      cache_ttl_seconds integer NOT NULL DEFAULT 300 CHECK (cache_ttl_seconds >= 1 AND cache_ttl_seconds <= 86400),
      status varchar(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    )
  `.execute(db);

  for (const table of P10A_TABLES) {
    await sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    `).execute(db);
  }

  // No hard DELETE on submitted evidence
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON submission_attachments TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE, DELETE ON datasource_definitions TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of [...P10A_TABLES].reverse()) {
    await sql.raw(`DROP TABLE IF EXISTS ${table}`).execute(db);
  }
}
