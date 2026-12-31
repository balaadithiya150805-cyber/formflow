import { Kysely, sql } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS workflow_actions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id),
      submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      level integer NOT NULL,
      action varchar(16) NOT NULL CHECK (action IN ('APPROVE', 'REJECT', 'RETURN', 'RESUBMIT')),
      actor_id uuid NOT NULL REFERENCES identities(id),
      remarks text,
      from_status varchar(24) NOT NULL,
      to_status varchar(24) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_workflow_actions_sub
      ON workflow_actions (tenant_id, submission_id, created_at ASC)
  `.execute(db);

  await sql`ALTER TABLE workflow_actions ENABLE ROW LEVEL SECURITY`.execute(db);
  await sql`ALTER TABLE workflow_actions FORCE ROW LEVEL SECURITY`.execute(db);
  await sql`DROP POLICY IF EXISTS tenant_isolation ON workflow_actions`.execute(db);
  await sql`
    CREATE POLICY tenant_isolation ON workflow_actions
      USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  `.execute(db);

  await safeRoleSql(db, 'GRANT SELECT, INSERT ON workflow_actions TO formflow_app');
  // Allow formflow_ddl to verify active officer assignee pools during locked publish
  await safeRoleSql(db, 'GRANT SELECT ON memberships, departments, designations, identities TO formflow_ddl');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS workflow_actions`.execute(db);
}
