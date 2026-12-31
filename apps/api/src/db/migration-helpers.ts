import { sql, type Kysely } from 'kysely';

/**
 * Executes a GRANT/REVOKE statement while gracefully skipping if the database
 * provider (e.g., Render/Neon managed Postgres) restricts role creation or grants.
 * On local Docker Postgres (superuser), every grant executes verbatim.
 */
export async function safeRoleSql(db: Kysely<unknown>, statement: string): Promise<void> {
  const escaped = statement.replace(/'/g, "''");
  await sql.raw(`
    DO $$
    BEGIN
      EXECUTE '${escaped}';
    EXCEPTION
      WHEN insufficient_privilege OR undefined_object THEN
        RAISE NOTICE 'Skipping role/grant statement on managed Postgres: %', '${escaped}';
    END
    $$;
  `).execute(db);
}
