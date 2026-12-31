import { Kysely, Migration, MigrationProvider, Migrator, PostgresDialect } from 'kysely';
import { createPgPool } from './pg-pool';
import * as m001 from './migrations/001_core_roles_and_tables';
import * as m002 from './migrations/002_form_registry';
import * as m003 from './migrations/003_runtime_submissions';
import * as m004 from './migrations/004_workflow_actions';
import * as m005 from './migrations/005_form_drafts';
import * as m006 from './migrations/006_label_bundles_insert_grant';
import * as m007 from './migrations/007_attachments_and_datasources';
import * as m008 from './migrations/008_admin_form_delete_grants';
import * as m009 from './migrations/009_subscriptions_and_billing';
import * as m010 from './migrations/010_super_admin_and_platform_ops';
import * as m011 from './migrations/011_tenant_branding';
import type { Database } from './types';

const migrations: Record<string, Migration> = {
  '001_core_roles_and_tables': m001,
  '002_form_registry': m002,
  '003_runtime_submissions': m003,
  '004_workflow_actions': m004,
  '005_form_drafts': m005,
  '006_label_bundles_insert_grant': m006,
  '007_attachments_and_datasources': m007,
  '008_admin_form_delete_grants': m008,
  '009_subscriptions_and_billing': m009,
  '010_super_admin_and_platform_ops': m010,
  '011_tenant_branding': m011,
};

class StaticMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return migrations;
  }
}

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = createPgPool(connectionString);
  const db = new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });

  try {
    const migrator = new Migrator({
      db,
      provider: new StaticMigrationProvider(),
    });
    const { error, results } = await migrator.migrateToLatest();

    for (const res of results ?? []) {
      if (res.status === 'Error') {
        throw new Error(`Migration failed: ${res.migrationName}`);
      }
    }
    if (error) {
      throw error;
    }
  } finally {
    await db.destroy();
  }
}
