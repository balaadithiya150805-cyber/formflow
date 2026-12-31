import { Kysely } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

export async function up(db: Kysely<unknown>): Promise<void> {
  // Allow formflow_app to append new immutable bundle_version rows on label_bundles
  // (UPDATE and DELETE remain forbidden to preserve bundle history).
  await safeRoleSql(db, 'GRANT INSERT ON label_bundles TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await safeRoleSql(db, 'REVOKE INSERT ON label_bundles FROM formflow_app');
}
