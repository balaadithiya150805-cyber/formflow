import { type Kysely } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

/**
 * Grants least-privilege DELETE rights strictly to formflow_ddl so tenant_admin
 * can clean up unwanted/test forms inside a single transaction without loosening
 * formflow_app runtime immutability. audit_logs remains strictly append-only.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await safeRoleSql(db, 'GRANT DELETE ON form_definitions, form_versions, workflow_versions, label_bundles, route_registry TO formflow_ddl');
  await safeRoleSql(db, 'GRANT SELECT, DELETE ON submissions, submission_revisions, workflow_actions, submission_attachments, form_drafts, ref_counters TO formflow_ddl');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await safeRoleSql(db, 'REVOKE DELETE ON form_definitions, form_versions, workflow_versions, label_bundles, route_registry FROM formflow_ddl');
  await safeRoleSql(db, 'REVOKE SELECT, DELETE ON submissions, submission_revisions, workflow_actions, submission_attachments, form_drafts, ref_counters FROM formflow_ddl');
}
