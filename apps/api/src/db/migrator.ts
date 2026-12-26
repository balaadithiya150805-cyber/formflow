import { Kysely, Migration, MigrationProvider, Migrator, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import * as m001 from './migrations/001_core_roles_and_tables';
import type { Database } from './types';

const migrations: Record<string, Migration> = {
  '001_core_roles_and_tables': m001,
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
