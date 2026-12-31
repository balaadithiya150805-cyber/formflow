import { Kysely, sql } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

const RUNTIME_TABLES = ['submissions', 'submission_revisions'] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS submissions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      form_definition_id uuid NOT NULL REFERENCES form_definitions(id),
      form_version_id uuid NOT NULL REFERENCES form_versions(id),
      workflow_version_id uuid REFERENCES workflow_versions(id),
      reference_no varchar(48) NOT NULL,
      applicant_id uuid NOT NULL REFERENCES identities(id),
      department_id uuid REFERENCES departments(id),
      status varchar(24) NOT NULL CHECK (status IN ('SUBMITTED', 'IN_REVIEW', 'RETURNED', 'APPROVED', 'REJECTED')),
      current_level integer,
      return_level integer,
      current_revision_no integer NOT NULL DEFAULT 1,
      payload_jsonb jsonb NOT NULL,
      data_snapshots jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, reference_no)
    )
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_submissions_tenant_applicant
      ON submissions (tenant_id, applicant_id, created_at DESC)
  `.execute(db);

  await sql`
    CREATE TABLE IF NOT EXISTS submission_revisions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      revision_no integer NOT NULL,
      form_version_id uuid NOT NULL REFERENCES form_versions(id),
      payload_jsonb jsonb NOT NULL,
      submitted_by uuid NOT NULL REFERENCES identities(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (submission_id, revision_no)
    )
  `.execute(db);

  for (const table of RUNTIME_TABLES) {
    await sql.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`).execute(db);
    await sql.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`).execute(db);
    await sql.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    `).execute(db);
  }

  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON submissions TO formflow_app');
  await safeRoleSql(db, 'GRANT SELECT, INSERT ON submission_revisions TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of [...RUNTIME_TABLES].reverse()) {
    await sql.raw(`DROP TABLE IF EXISTS ${table}`).execute(db);
  }
}
