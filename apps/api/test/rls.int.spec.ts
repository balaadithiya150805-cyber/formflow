import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import { runMigrations } from '../src/db/migrator';
import { withTenantContext } from '../src/db/tenant-context';
import type { Database } from '../src/db/types';

describe('Multitenancy, RLS, and DB Roles (RQ-01, RQ-02)', () => {
  let container: StartedPostgreSqlContainer;
  let adminPool: Pool;
  let appPool: Pool;
  let appDb: Kysely<Database>;
  let tenantA: string;
  let tenantB: string;

  beforeAll(async () => {
    let adminUrl = process.env.DATABASE_ADMIN_URL;
    if (!adminUrl) {
      container = await new PostgreSqlContainer('postgres:16-alpine').start();
      adminUrl = container.getConnectionUri();
    }
    await runMigrations(adminUrl);

    adminPool = new Pool({ connectionString: adminUrl });
    const appUrl = adminUrl.replace(
      /postgres:\/\/[^@]+@/,
      'postgres://formflow_app:dev_app_pw@',
    );
    appPool = new Pool({ connectionString: appUrl });
    appDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });

    const resA = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('dept_a', 'Department A') RETURNING id`,
    );
    const resB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('dept_b', 'Department B') RETURNING id`,
    );
    tenantA = resA.rows[0]!.id;
    tenantB = resB.rows[0]!.id;

    await adminPool.query(
      `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'd1', 'A Dept'), ($2, 'd2', 'B Dept')`,
      [tenantA, tenantB],
    );
  });

  afterAll(async () => {
    await appDb?.destroy();
    await adminPool?.end();
    await container?.stop();
  });

  it('returns only tenant A rows inside tenant A context without explicit WHERE filter', async () => {
    const rows = await withTenantContext(appDb, tenantA, async (trx) => {
      return trx.selectFrom('departments').selectAll().execute();
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tenant_id).toBe(tenantA);
    expect(rows[0]!.code).toBe('d1');
  });

  it('returns zero rows when app.current_tenant_id is not set', async () => {
    const rows = await appDb.selectFrom('departments').selectAll().execute();
    expect(rows).toHaveLength(0);
  });

  it('rejects inserting a row with a different tenant_id (WITH CHECK)', async () => {
    await expect(
      withTenantContext(appDb, tenantA, async (trx) => {
        await trx
          .insertInto('departments')
          .values({ tenant_id: tenantB, code: 'evil', name: 'Evil' })
          .execute();
      }),
    ).rejects.toThrow();
  });

  it('prevents formflow_app from running DDL (CREATE/ALTER/DROP)', async () => {
    await expect(
      sql`CREATE TABLE forms.hacked (id int)`.execute(appDb),
    ).rejects.toThrow();
    await expect(
      sql`DROP TABLE departments`.execute(appDb),
    ).rejects.toThrow();
  });

  it('verifies every tenant table has RLS enabled and forced in pg_class', async () => {
    const res = await adminPool.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND relname IN ('tenants', 'departments', 'designations', 'memberships', 'refresh_tokens', 'audit_logs', 'outbox', 'ref_counters')`,
    );
    expect(res.rows).toHaveLength(8);
    for (const row of res.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }
  });
});
