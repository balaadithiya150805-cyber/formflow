import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import cookieParser from 'cookie-parser';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { AuditController } from '../src/audit/audit.controller';
import { AUDIT_TOKENS, AuditService } from '../src/audit/audit.service';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { runMigrations } from '../src/db/migrator';
import { withTenantContext } from '../src/db/tenant-context';
import type { Database } from '../src/db/types';
import { RuntimeFormsController } from '../src/runtime-forms/runtime-forms.controller';
import { RUNTIME_TOKENS, RuntimeFormsService } from '../src/runtime-forms/runtime-forms.service';
import { SchemaHubController } from '../src/schema-hub/schema-hub.controller';
import { SCHEMA_HUB_TOKENS, SchemaHubService, tenantKeyFromId } from '../src/schema-hub/schema-hub.service';
import { WorkflowController } from '../src/workflow/workflow.controller';
import { WORKFLOW_TOKENS, WorkflowService } from '../src/workflow/workflow.service';

describe('Phase P6: Database Backup & Restore Verification', () => {
  let srcContainer: StartedPostgreSqlContainer;
  let dstContainer: StartedPostgreSqlContainer;

  afterAll(async () => {
    await srcContainer?.stop();
    await dstContainer?.stop();
  });

  it('dumps roles + data via pg_dump and restores into a fresh Postgres 16 container with forced RLS and valid audit chain', async () => {
    srcContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    const srcAdminUrl = srcContainer.getConnectionUri();
    await runMigrations(srcAdminUrl);

    const srcAdminPool = new Pool({ connectionString: srcAdminUrl });
    const srcAppPool = new Pool({
      connectionString: srcAdminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_app:dev_app_pw@'),
    });
    const srcDdlPool = new Pool({
      connectionString: srcAdminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_ddl:dev_ddl_pw@'),
    });
    const srcAppDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: srcAppPool }) });
    const srcDdlDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: srcDdlPool }) });

    const tA = await srcAdminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('bak_a', 'Backup Dept') RETURNING id`,
    );
    const tenantA = tA.rows[0]!.id;

    const desig = await srcAdminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'CLERK', 'Clerk') RETURNING id`,
      [tenantA],
    );
    const uAdmin = await srcAdminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('bak-admin@example.gov', 'x', 'Admin') RETURNING id`,
    );
    const uApp = await srcAdminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('bak-app@example.gov', 'x', 'Applicant') RETURNING id`,
    );
    const uClerk = await srcAdminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('bak-clerk@example.gov', 'x', 'Clerk') RETURNING id`,
    );
    const adminId = uAdmin.rows[0]!.id;
    const appId = uApp.rows[0]!.id;
    const clerkId = uClerk.rows[0]!.id;

    await srcAdminPool.query(
      `INSERT INTO memberships (tenant_id, identity_id, role, designation_id) VALUES
         ($1, $2, 'tenant_admin', NULL),
         ($1, $3, 'applicant', NULL),
         ($1, $4, 'officer', $5)`,
      [tenantA, adminId, appId, clerkId, desig.rows[0]!.id],
    );

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p6-bak-kid',
      accessTtlSeconds: 900,
    });

    const tokenAdmin = await jwtService.signAccessToken({
      sub: adminId,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-000000000001',
    });
    const tokenApplicant = await jwtService.signAccessToken({
      sub: appId,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-000000000002',
    });
    const tokenClerk = await jwtService.signAccessToken({
      sub: clerkId,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-000000000003',
    });

    const srcMod = await Test.createTestingModule({
      controllers: [SchemaHubController, RuntimeFormsController, WorkflowController, AuditController],
      providers: [
        SchemaHubService,
        RuntimeFormsService,
        WorkflowService,
        AuditService,
        AuthGuard,
        { provide: SCHEMA_HUB_TOKENS.APP_DB, useValue: srcAppDb },
        { provide: SCHEMA_HUB_TOKENS.DDL_DB, useValue: srcDdlDb },
        { provide: RUNTIME_TOKENS.APP_DB, useValue: srcAppDb },
        { provide: WORKFLOW_TOKENS.APP_DB, useValue: srcAppDb },
        { provide: AUDIT_TOKENS.APP_DB, useValue: srcAppDb },
        { provide: AUTH_TOKENS.JWT, useValue: jwtService },
      ],
    }).compile();

    const srcApp = srcMod.createNestApplication();
    srcApp.setGlobalPrefix('api/v1');
    srcApp.use(cookieParser());
    await srcApp.init();

    // Publish form, submit record, and approve it
    await request(srcApp.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'bak01', name: 'Backup Form', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['title'],
          properties: { title: { type: 'string', maxLength: 60 } },
        },
        workflow: { levels: [{ level: 1, name: 'L1', designationCode: 'CLERK' }] },
      })
      .expect(201);

    const sub = await request(srcApp.getHttpServer())
      .post('/api/v1/forms/bak01/submissions')
      .set('Authorization', `Bearer ${tokenApplicant}`)
      .send({ title: 'Restore Test' })
      .expect(201);

    await request(srcApp.getHttpServer())
      .post(`/api/v1/submissions/${sub.body.id}/actions`)
      .set('Authorization', `Bearer ${tokenClerk}`)
      .send({ action: 'APPROVE', remarks: 'Approved' })
      .expect(200);

    await srcApp.close();
    await srcAppDb.destroy();
    await srcDdlDb.destroy();
    await srcAdminPool.end();

    // Dump roles (excluding pre-existing superuser role) + full database inside source container
    const dbName = srcContainer.getDatabase();
    const dbUser = srcContainer.getUsername();

    const rolesDump = await srcContainer.exec([
      'sh',
      '-c',
      `pg_dumpall -U ${dbUser} --roles-only | grep -vE '^(CREATE|ALTER) ROLE ${dbUser}\\b'`,
    ]);
    expect(rolesDump.exitCode).toBe(0);

    const dataDump = await srcContainer.exec([
      'pg_dump',
      '-U',
      dbUser,
      '-d',
      dbName,
      '--no-owner',
      '--no-acl',
    ]);
    expect(dataDump.exitCode).toBe(0);

    // Also dump grants separately (since --no-acl omits GRANTs; actually pg_dump WITH ACLs works!)
    const fullDump = await srcContainer.exec([
      'pg_dump',
      '-U',
      dbUser,
      '-d',
      dbName,
    ]);
    expect(fullDump.exitCode).toBe(0);

    // Start fresh destination Postgres 16 container and restore with ON_ERROR_STOP=1
    dstContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    const dstDbName = dstContainer.getDatabase();
    const dstUser = dstContainer.getUsername();
    const dstAdminUrl = dstContainer.getConnectionUri();

    const restoreSql = `${rolesDump.output}\n${fullDump.output}`;
    const restoreRes = await dstContainer.exec([
      'sh',
      '-c',
      `cat <<'__FORMFLOW_DUMP_EOF__' | psql -U ${dstUser} -d ${dstDbName} -v ON_ERROR_STOP=1\n${restoreSql}\n__FORMFLOW_DUMP_EOF__`,
    ]);
    expect(restoreRes.exitCode).toBe(0);

    // Verify restored dynamic table + forced RLS + tenant isolation + audit/verify
    const dstAdminPool = new Pool({ connectionString: dstAdminUrl });
    const dstAppPool = new Pool({
      connectionString: dstAdminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_app:dev_app_pw@'),
    });
    const dstAppDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: dstAppPool }) });

    const expectedTable = `t_${tenantKeyFromId(tenantA)}_f_bak01_g1`;
    const rlsCheck = await dstAdminPool.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'forms' AND c.relname = $1`,
      [expectedTable],
    );
    expect(rlsCheck.rows).toHaveLength(1);
    expect(rlsCheck.rows[0]?.relrowsecurity).toBe(true);
    expect(rlsCheck.rows[0]?.relforcerowsecurity).toBe(true);

    // Zero rows without tenant context, 1 row inside tenantA context via formflow_app
    const noCtx = await dstAppDb.selectFrom('submissions').selectAll().execute();
    expect(noCtx).toHaveLength(0);
    const withCtx = await withTenantContext(dstAppDb, tenantA, (trx) =>
      trx.selectFrom('submissions').selectAll().execute(),
    );
    expect(withCtx).toHaveLength(1);

    const dstMod = await Test.createTestingModule({
      controllers: [AuditController],
      providers: [
        AuditService,
        AuthGuard,
        { provide: AUDIT_TOKENS.APP_DB, useValue: dstAppDb },
        { provide: AUTH_TOKENS.JWT, useValue: jwtService },
      ],
    }).compile();

    const dstApp = dstMod.createNestApplication();
    dstApp.setGlobalPrefix('api/v1');
    dstApp.use(cookieParser());
    await dstApp.init();

    const verifyRes = await request(dstApp.getHttpServer())
      .get('/api/v1/audit/verify')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(200);
    expect(verifyRes.body.valid).toBe(true);
    expect(verifyRes.body.count).toBe(3);

    await dstApp.close();
    await dstAppDb.destroy();
    await dstAdminPool.end();
  }, 90_000);
});
