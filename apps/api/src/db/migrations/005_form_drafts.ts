import { Kysely, sql } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS form_drafts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      code varchar(16) NOT NULL,
      name varchar(120) NOT NULL,
      builder_model_json jsonb NOT NULL,
      workflow_json jsonb,
      labels_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_by uuid NOT NULL REFERENCES identities(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    )
  `.execute(db);

  await sql`ALTER TABLE form_drafts ENABLE ROW LEVEL SECURITY`.execute(db);
  await sql`ALTER TABLE form_drafts FORCE ROW LEVEL SECURITY`.execute(db);
  await sql`DROP POLICY IF EXISTS tenant_isolation ON form_drafts`.execute(db);
  await sql`
    CREATE POLICY tenant_isolation ON form_drafts
      USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  `.execute(db);

  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE, DELETE ON form_drafts TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS form_drafts`.execute(db);
}
