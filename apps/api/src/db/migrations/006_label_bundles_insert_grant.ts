import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // Allow formflow_app to append new immutable bundle_version rows on label_bundles
  // (UPDATE and DELETE remain forbidden to preserve bundle history).
  await sql`GRANT INSERT ON label_bundles TO formflow_app`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`REVOKE INSERT ON label_bundles FROM formflow_app`.execute(db);
}
