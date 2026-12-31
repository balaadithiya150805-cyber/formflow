import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import cookieParser from 'cookie-parser';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { runMigrations } from '../src/db/migrator';
import type { Database } from '../src/db/types';
import { RuntimeFormsController } from '../src/runtime-forms/runtime-forms.controller';
import { RuntimeFormsService } from '../src/runtime-forms/runtime-forms.service';
import { SchemaHubController } from '../src/schema-hub/schema-hub.controller';
import { SCHEMA_HUB_TOKENS, SchemaHubService } from '../src/schema-hub/schema-hub.service';

describe('Admin Delete Form Endpoint (Testcontainers)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;

  let tokenAdminA: string;
  let tokenAdminB: string;
  let tokenApplicantA: string;
  let tokenOfficerA: string;
  let tenantA: string;

  beforeAll(async () => {
    let adminUrl = process.env.DATABASE_ADMIN_URL;
    if (!adminUrl) {
      container = await new PostgreSqlContainer('postgres:16-alpine').start();
      adminUrl = container.getConnectionUri();
    }
    await runMigrations(adminUrl);

    adminPool = new Pool({ connectionString: adminUrl });
    appPool = new Pool({
      connectionString: adminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_app:dev_app_pw@'),
    });
    ddlPool = new Pool({
      connectionString: adminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_ddl:dev_ddl_pw@'),
    });
    appDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });
    ddlDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: ddlPool }) });

    const tA = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('del_a', 'Delete A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('del_b', 'Delete B') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;
    const tenantB = tB.rows[0]!.id;

    const uAdminA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('del-admin@a.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uAdminB = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('del-admin@b.gov', 'x', 'Admin B') RETURNING id`,
    );
    const uAppA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('del-app@a.gov', 'x', 'Applicant A') RETURNING id`,
    );
    const uOffA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('del-off@a.gov', 'x', 'Officer A') RETURNING id`,
    );

    const mA = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role) VALUES
       ($1, $2, 'tenant_admin'), ($1, $3, 'applicant'), ($1, $4, 'officer') RETURNING id`,
      [tenantA, uAdminA.rows[0]!.id, uAppA.rows[0]!.id, uOffA.rows[0]!.id],
    );
    const mB = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role) VALUES ($1, $2, 'tenant_admin') RETURNING id`,
      [tenantB, uAdminB.rows[0]!.id],
    );

    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwt = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'del-k1',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwt.signAccessToken({
      sub: uAdminA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[0]!.id,
      role: 'tenant_admin',
    });
    tokenApplicantA = await jwt.signAccessToken({
      sub: uAppA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[1]!.id,
      role: 'applicant',
    });
    tokenOfficerA = await jwt.signAccessToken({
      sub: uOffA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[2]!.id,
      role: 'officer',
    });
    tokenAdminB = await jwt.signAccessToken({
      sub: uAdminB.rows[0]!.id,
      tenantId: tenantB,
      membershipId: mB.rows[0]!.id,
      role: 'tenant_admin',
    });

    const modRef = await Test.createTestingModule({
      controllers: [SchemaHubController, RuntimeFormsController],
      providers: [
        SchemaHubService,
        RuntimeFormsService,
        { provide: SCHEMA_HUB_TOKENS.APP_DB, useValue: appDb },
        { provide: SCHEMA_HUB_TOKENS.DDL_DB, useValue: ddlDb },
        { provide: AUTH_TOKENS.JWT, useValue: jwt },
        AuthGuard,
      ],
    }).compile();

    app = modRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.destroy();
    await ddlDb?.destroy();
    await adminPool?.end();
    await container?.stop();
  });

  it('enforces admin RBAC, tenant isolation, cascades submissions + drops forms.* tables cleanly, and audits deletion', async () => {
    const pubRes = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'tmp01', name: 'Temp Test Form', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['full_name'],
          properties: {
            full_name: { type: 'string', maxLength: 100 },
            items: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: { item_name: { type: 'string' } },
              },
            },
          },
        },
      })
      .expect(201);

    const physicalTable = pubRes.body.physicalTable as string;

    // Submit a test record with child row
    await request(app.getHttpServer())
      .post('/api/v1/forms/tmp01/submissions')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send({ full_name: 'Test User', items: [{ item_name: 'Line 1' }] })
      .expect(201);

    // Non-admin roles receive 403
    await request(app.getHttpServer())
      .delete('/api/v1/hub/forms/tmp01')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .expect(403);
    await request(app.getHttpServer())
      .delete('/api/v1/hub/forms/tmp01')
      .set('Authorization', `Bearer ${tokenOfficerA}`)
      .expect(403);

    // Cross-tenant admin receives 404
    await request(app.getHttpServer())
      .delete('/api/v1/hub/forms/tmp01')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .expect(404);

    // Admin A deletes form cleanly
    const delRes = await request(app.getHttpServer())
      .delete('/api/v1/hub/forms/tmp01')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);
    expect(delRes.body).toEqual({ deleted: true, formCode: 'tmp01' });

    // Verify physical table is dropped and registry/submission rows are gone
    const tableCheck = await adminPool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'forms' AND table_name = $1`,
      [physicalTable],
    );
    expect(tableCheck.rows).toHaveLength(0);

    const defCheck = await adminPool.query(
      `SELECT id FROM form_definitions WHERE tenant_id = $1 AND code = 'tmp01'`,
      [tenantA],
    );
    expect(defCheck.rows).toHaveLength(0);

    const auditCheck = await adminPool.query(
      `SELECT action FROM audit_logs WHERE tenant_id = $1 AND action = 'form.deleted'`,
      [tenantA],
    );
    expect(auditCheck.rows).toHaveLength(1);
  });
});
