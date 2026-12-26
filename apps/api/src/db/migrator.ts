import { Kysely, Migration, MigrationProvider, Migrator, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import * as m001 from './migrations/001_core_roles_and_tables';
import * as m002 from './migrations/002_form_registry';
import * as m003 from './migrations/003_runtime_submissions';
import * as m004 from './migrations/004_workflow_actions';
import * as m005 from './migrations/005_form_drafts';
import type { Database } from './types';

const migrations: Record<string, Migration> = {
  '001_core_roles_and_tables': m001,
  '002_form_registry': m002,
  '003_runtime_submissions': m003,
  '004_workflow_actions': m004,
  '005_form_drafts': m005,
};

class StaticMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return migrations;
  }
}

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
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
