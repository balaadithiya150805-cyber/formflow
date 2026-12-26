import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import cookieParser from 'cookie-parser';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { runMigrations } from '../src/db/migrator';
import { withTenantContext } from '../src/db/tenant-context';
import type { Database } from '../src/db/types';
import { SchemaHubController } from '../src/schema-hub/schema-hub.controller';
import {
  SCHEMA_HUB_TOKENS,
  SchemaHubService,
  tenantKeyFromId,
} from '../src/schema-hub/schema-hub.service';

describe('Phase P2: Schema Hub Preview, Transactional Publish & Registry (RQ-07, RQ-08)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;
  let hubService: SchemaHubService;
  let jwtService: JwtTokenService;

  let tenantA: string;
  let tenantB: string;
  let adminUserA: string;
  let adminUserB: string;
  let tokenAdminA: string;
  let tokenAdminB: string;
  let tokenApplicantA: string;
  let tokenOfficerA: string;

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
    const ddlUrl = adminUrl.replace(
      /postgres:\/\/[^@]+@/,
      'postgres://formflow_ddl:dev_ddl_pw@',
    );

    appPool = new Pool({ connectionString: appUrl });
    ddlPool = new Pool({ connectionString: ddlUrl });
    appDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });
    ddlDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: ddlPool }) });

    const tA = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('dept_a', 'Department A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('dept_b', 'Department B') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;
    tenantB = tB.rows[0]!.id;

    const uA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('admin-a@example.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uB = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('admin-b@example.gov', 'x', 'Admin B') RETURNING id`,
    );
    adminUserA = uA.rows[0]!.id;
    adminUserB = uB.rows[0]!.id;

    const desigA = await adminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'reviewer', 'Reviewer') RETURNING id`,
      [tenantA],
    );
    await adminPool.query(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'reviewer', 'Reviewer')`,
      [tenantB],
    );
    await adminPool.query(
      `INSERT INTO memberships (tenant_id, identity_id, role, designation_id) VALUES ($1, $2, 'officer', $3)`,
      [tenantA, adminUserA, desigA.rows[0]!.id],
    );

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p2-test-kid',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwtService.signAccessToken({
      sub: adminUserA,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000a1',
    });
    tokenAdminB = await jwtService.signAccessToken({
      sub: adminUserB,
      tenantId: tenantB,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000b1',
    });
    tokenApplicantA = await jwtService.signAccessToken({
      sub: adminUserA,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-0000000000a2',
    });
    tokenOfficerA = await jwtService.signAccessToken({
      sub: adminUserA,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-0000000000a3',
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [SchemaHubController],
      providers: [
        SchemaHubService,
        AuthGuard,
        { provide: SCHEMA_HUB_TOKENS.APP_DB, useValue: appDb },
        { provide: SCHEMA_HUB_TOKENS.DDL_DB, useValue: ddlDb },
        { provide: AUTH_TOKENS.JWT, useValue: jwtService },
      ],
    }).compile();

    hubService = moduleRef.get(SchemaHubService);
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.destroy();
    await ddlDb?.destroy();
    await adminPool?.end();
    await container?.stop();
  });

  it('dry-run preview validates without creating tables and returns JSON-path errors on invalid schema', async () => {
    const badRes = await request(app.getHttpServer())
      .post('/api/v1/hub/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'bad01', name: 'Bad', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            secret: { type: 'string', 'x-relation': { table: 'refresh_tokens', column: 'id' } },
          },
        },
      })
      .expect(400);

    expect(badRes.body.code).toBe('E_PACKAGE_INVALID');
    expect(badRes.body.details[0].code).toBe('E_RELATION_FORBIDDEN');

    const goodRes = await request(app.getHttpServer())
      .post('/api/v1/hub/preview')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'dry01', name: 'Dry Run', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { full_name: { type: 'string', maxLength: 80 } },
        },
      })
      .expect(200);

    expect(goodRes.body.valid).toBe(true);
    const tables = await adminPool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'forms' AND tablename LIKE '%dry01%'`,
    );
    expect(tables.rows).toHaveLength(0);
  });

  it('blocks non-admin roles (applicant, officer) from publishing (403)', async () => {
    const pkg = {
      manifest: { specVersion: '0.1.0', code: 'authz01', name: 'Authz', version: 1 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { note: { type: 'string' } },
      },
    };

    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send(pkg)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenOfficerA}`)
      .send(pkg)
      .expect(403);
  });

  it('publishes parent + child tables with forced RLS, audit log, and allows same form_code across tenants', async () => {
    const pkgA = {
      manifest: { specVersion: '0.1.0', code: 'income', name: 'Income Cert A', version: 1 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['applicant_name'],
        properties: {
          applicant_name: { type: 'string', maxLength: 100 },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { source: { type: 'string', maxLength: 60 } },
            },
          },
        },
      },
      workflow: {
        levels: [{ level: 1, name: 'Review', designationCode: 'reviewer' }],
      },
    };

    const pkgB = {
      manifest: { specVersion: '0.1.0', code: 'income', name: 'Income Cert B', version: 1 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['annual_total'],
        properties: {
          annual_total: { type: 'integer' },
        },
      },
    };

    const pubA = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send(pkgA)
      .expect(201);

    const pubB = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send(pkgB)
      .expect(201);

    const expectedTableA = `t_${tenantKeyFromId(tenantA)}_f_income_g1`;
    const expectedChildA = `t_${tenantKeyFromId(tenantA)}_f_income_g1_items`;
    const expectedTableB = `t_${tenantKeyFromId(tenantB)}_f_income_g1`;

    expect(pubA.body.physicalTable).toBe(expectedTableA);
    expect(pubB.body.physicalTable).toBe(expectedTableB);

    // Verify RLS enabled and forced on all 3 generated tables in forms.*
    const rlsRes = await adminPool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'forms' AND relname IN ($1, $2, $3)`,
      [expectedTableA, expectedChildA, expectedTableB],
    );
    expect(rlsRes.rows).toHaveLength(3);
    for (const row of rlsRes.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    // Verify formflow_app inserts/reads isolated by tenant
    await withTenantContext(appDb, tenantA, async (trx) => {
      await sql.raw(
        `INSERT INTO "forms"."${expectedTableA}" (tenant_id, submission_id, c_applicant_name) VALUES ('${tenantA}', gen_random_uuid(), 'Alice')`,
      ).execute(trx);
    });
    const crossRead = await withTenantContext(appDb, tenantB, async (trx) => {
      const res = await sql.raw<{ c_applicant_name: string }>(
        `SELECT c_applicant_name FROM "forms"."${expectedTableA}"`,
      ).execute(trx);
      return res.rows;
    });
    expect(crossRead).toHaveLength(0);

    // Verify cross-tenant HTTP probe returns 404 (never 403) and invalid UUID returns 400
    await request(app.getHttpServer())
      .get(`/api/v1/hub/forms/${pubB.body.formDefinitionId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(404);

    await request(app.getHttpServer())
      .get('/api/v1/hub/forms/not-a-uuid')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(400);

    // Verify authenticated tenant-scoped OpenAPI endpoint
    await request(app.getHttpServer())
      .get('/api/v1/forms/income/openapi.json')
      .expect(401);

    const openApiRes = await request(app.getHttpServer())
      .get('/api/v1/forms/income/openapi.json')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);
    expect(openApiRes.body.openapi).toBe('3.0.3');

    // Verify audit_logs recorded form.published
    const auditRows = await adminPool.query<{ action: string; seq_num: string; curr_hash: string }>(
      `SELECT action, seq_num, curr_hash FROM audit_logs WHERE tenant_id = $1`,
      [tenantA],
    );
    expect(auditRows.rows[0]?.action).toBe('form.published');
    expect(auditRows.rows[0]?.curr_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('handles additive v2 (ALTER g1) and breaking v3 (CREATE g2) without touching g1', async () => {
    const v1 = {
      manifest: { specVersion: '0.1.0', code: 'evol01', name: 'Evolving', version: 1 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['title'],
        properties: { title: { type: 'string', maxLength: 50 } },
      },
    };
    const r1 = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send(v1)
      .expect(201);
    expect(r1.body.generation).toBe(1);

    const v2 = {
      manifest: { specVersion: '0.1.0', code: 'evol01', name: 'Evolving', version: 2 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['title'],
        properties: {
          title: { type: 'string', maxLength: 100 },
          notes: { type: 'string', maxLength: 200 },
        },
      },
    };
    const r2 = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send(v2)
      .expect(201);
    expect(r2.body.generation).toBe(1);
    expect(r2.body.diff.classification).toBe('safe');

    const v3 = {
      manifest: { specVersion: '0.1.0', code: 'evol01', name: 'Evolving', version: 3 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['title'],
        properties: {
          title: { type: 'integer' },
        },
      },
    };
    const r3 = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send(v3)
      .expect(201);
    expect(r3.body.generation).toBe(2);
    expect(r3.body.diff.classification).toBe('breaking');
  });

  it('rolls back completely on mid-transaction failure with zero orphan tables or registry rows', async () => {
    const pkg = {
      manifest: { specVersion: '0.1.0', code: 'fail01', name: 'Fail Rollback', version: 1 },
      formSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { label: { type: 'string' } },
      },
    };

    await expect(
      hubService.publish(
        {
          sub: adminUserA,
          tenantId: tenantA,
          role: 'tenant_admin',
          membershipId: '00000000-0000-0000-0000-0000000000a1',
        },
        pkg,
        async () => {
          throw new Error('Simulated mid-transaction failure');
        },
      ),
    ).rejects.toThrow('Simulated mid-transaction failure');

    const tables = await adminPool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'forms' AND tablename LIKE '%fail01%'`,
    );
    expect(tables.rows).toHaveLength(0);

    const defs = await adminPool.query(
      `SELECT id FROM form_definitions WHERE tenant_id = $1 AND code = 'fail01'`,
      [tenantA],
    );
    expect(defs.rows).toHaveLength(0);
  });
});
