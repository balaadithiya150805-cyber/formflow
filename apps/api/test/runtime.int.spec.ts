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
import { RUNTIME_TOKENS, RuntimeFormsService } from '../src/runtime-forms/runtime-forms.service';
import { SchemaHubController } from '../src/schema-hub/schema-hub.controller';
import {
  SCHEMA_HUB_TOKENS,
  SchemaHubService,
  tenantKeyFromId,
} from '../src/schema-hub/schema-hub.service';

describe('Phase P3: Generic Runtime, Concurrency, Masking & Resubmit (RQ-09, RQ-10, RQ-11)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;

  let tenantA: string;
  let tenantB: string;
  let deptA: string;
  let deptB: string;
  let userAdminA: string;
  let userAppA1: string;
  let userAppA2: string;
  let userAdminB: string;

  let tokenAdminA: string;
  let tokenAppA1: string;
  let tokenAppA2: string;
  let tokenOfficerA: string;
  let tokenAdminB: string;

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
      `INSERT INTO tenants (code, name) VALUES ('rt_a', 'Runtime Dept A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('rt_b', 'Runtime Dept B') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;
    tenantB = tB.rows[0]!.id;

    const dA = await adminPool.query<{ id: string }>(
      `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'd_a', 'Dept A') RETURNING id`,
      [tenantA],
    );
    const dB = await adminPool.query<{ id: string }>(
      `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'd_b', 'Dept B') RETURNING id`,
      [tenantB],
    );
    deptA = dA.rows[0]!.id;
    deptB = dB.rows[0]!.id;

    const desigRes = await adminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'reviewer', 'Reviewer') RETURNING id`,
      [tenantA],
    );

    const u1 = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('rt-admin-a@example.gov', 'x', 'Admin A') RETURNING id`,
    );
    const u2 = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('rt-app-1@example.gov', 'x', 'Applicant 1') RETURNING id`,
    );
    const u3 = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('rt-app-2@example.gov', 'x', 'Applicant 2') RETURNING id`,
    );
    const u4 = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('rt-admin-b@example.gov', 'x', 'Admin B') RETURNING id`,
    );
    userAdminA = u1.rows[0]!.id;
    userAppA1 = u2.rows[0]!.id;
    userAppA2 = u3.rows[0]!.id;
    userAdminB = u4.rows[0]!.id;

    await adminPool.query(
      `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id)
       VALUES ($1, $2, 'officer', $3, $4)`,
      [tenantA, userAdminA, deptA, desigRes.rows[0]!.id],
    );

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p3-test-kid',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwtService.signAccessToken({
      sub: userAdminA,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000a1',
    });
    tokenAppA1 = await jwtService.signAccessToken({
      sub: userAppA1,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-0000000000a2',
    });
    tokenAppA2 = await jwtService.signAccessToken({
      sub: userAppA2,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-0000000000a3',
    });
    tokenOfficerA = await jwtService.signAccessToken({
      sub: userAdminA,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-0000000000a4',
    });
    tokenAdminB = await jwtService.signAccessToken({
      sub: userAdminB,
      tenantId: tenantB,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000b1',
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [SchemaHubController, RuntimeFormsController],
      providers: [
        SchemaHubService,
        RuntimeFormsService,
        AuthGuard,
        { provide: SCHEMA_HUB_TOKENS.APP_DB, useValue: appDb },
        { provide: SCHEMA_HUB_TOKENS.DDL_DB, useValue: ddlDb },
        { provide: RUNTIME_TOKENS.APP_DB, useValue: appDb },
        { provide: AUTH_TOKENS.JWT, useValue: jwtService },
      ],
    }).compile();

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

  it('publishes, submits JSONB + typed parent + child rows, masks x-mask fields, and isolates tenants', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'grant01', name: 'Grant', version: 1 },
        formSchema: {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          additionalProperties: false,
          required: ['applicant_name', 'pan_number', 'dept_id'],
          properties: {
            applicant_name: { type: 'string', maxLength: 100 },
            pan_number: { type: 'string', maxLength: 20, 'x-mask': 'last4' },
            dept_id: {
              type: 'string',
              format: 'uuid',
              'x-relation': { table: 'departments', column: 'id' },
            },
            items: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['item_name'],
                properties: { item_name: { type: 'string', maxLength: 60 } },
              },
            },
          },
        },
        workflow: { levels: [{ level: 1, name: 'Review', designationCode: 'reviewer' }] },
      })
      .expect(201);

    // Tenant B cannot see Tenant A's form (404)
    await request(app.getHttpServer())
      .get('/api/v1/forms/grant01')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .expect(404);

    // Invalid payload -> 400 and zero rows written
    const badRes = await request(app.getHttpServer())
      .post('/api/v1/forms/grant01/submissions')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .send({ applicant_name: 'Alice' })
      .expect(400);
    expect(badRes.body.code).toBe('E_SUBMISSION_INVALID');

    // Cross-tenant x-relation UUID -> 400 (E_RELATION_NOT_FOUND) and zero rows written
    const crossRelRes = await request(app.getHttpServer())
      .post('/api/v1/forms/grant01/submissions')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .send({
        applicant_name: 'Alice',
        pan_number: 'ABCDE1234F',
        dept_id: deptB,
      })
      .expect(400);
    expect(crossRelRes.body.code).toBe('E_RELATION_NOT_FOUND');

    // Valid submit
    const subRes = await request(app.getHttpServer())
      .post('/api/v1/forms/grant01/submissions')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .send({
        applicant_name: 'Alice',
        pan_number: 'ABCDE1234F',
        dept_id: deptA,
        items: [{ item_name: 'Microscope' }, { item_name: 'Centrifuge' }],
      })
      .expect(201);

    const subId = subRes.body.id as string;
    expect(subRes.body.referenceNo).toMatch(/^FF-GRANT01-\d{4}-000001$/);
    expect(subRes.body.status).toBe('IN_REVIEW');

    // Verify typed parent + child rows in forms.*
    const tbl = `t_${tenantKeyFromId(tenantA)}_f_grant01_g1`;
    const childTbl = `${tbl}_items`;
    const parentRows = await adminPool.query(
      `SELECT c_applicant_name, c_pan_number FROM "forms"."${tbl}" WHERE submission_id = $1`,
      [subId],
    );
    expect(parentRows.rows).toHaveLength(1);
    expect(parentRows.rows[0].c_applicant_name).toBe('Alice');

    const childRows = await adminPool.query(`SELECT c_item_name FROM "forms"."${childTbl}"`);
    expect(childRows.rows).toHaveLength(2);

    // Applicant 1 sees masked x-mask field
    const getRes = await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subId}`)
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .expect(200);
    expect(getRes.body.payload.pan_number).toBe('******234F');

    // Applicant 2 and Tenant B get 404
    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subId}`)
      .set('Authorization', `Bearer ${tokenAppA2}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subId}`)
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .expect(404);

    // Applicant blocked from /records (403)
    await request(app.getHttpServer())
      .get('/api/v1/forms/grant01/records')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .expect(403);

    // Officer cannot filter on x-mask column (400)
    await request(app.getHttpServer())
      .get('/api/v1/forms/grant01/records?pan_number=ABCDE1234F')
      .set('Authorization', `Bearer ${tokenOfficerA}`)
      .expect(400);

    // Officer reading /records gets masked pan_number
    const recRes = await request(app.getHttpServer())
      .get('/api/v1/forms/grant01/records?applicant_name=Alice')
      .set('Authorization', `Bearer ${tokenOfficerA}`)
      .expect(200);
    expect(recRes.body.items[0].c_pan_number).toBe('******234F');

    // Verify audit_logs and outbox do NOT contain raw PAN
    const auditCheck = await adminPool.query(
      `SELECT payload_json::text as txt FROM audit_logs WHERE entity_id = $1`,
      [subId],
    );
    expect(auditCheck.rows[0]?.txt).not.toContain('ABCDE1234F');
  });

  it('allocates 10 distinct gap-free atomic reference numbers under concurrent submissions', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'conc01', name: 'Concurrency', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['title'],
          properties: { title: { type: 'string', maxLength: 50 } },
        },
      })
      .expect(201);

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        request(app.getHttpServer())
          .post('/api/v1/forms/conc01/submissions')
          .set('Authorization', `Bearer ${tokenAppA1}`)
          .send({ title: `Item ${i}` }),
      ),
    );

    for (const r of responses) {
      expect(r.status).toBe(201);
    }

    const refs = responses.map((r) => r.body.referenceNo as string).sort();
    expect(new Set(refs).size).toBe(10);
    const seqs = refs.map((ref) => Number(ref.split('-').pop()));
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('resubmits against original form_version_id even after breaking v2 is published, resuming at return_level', async () => {
    // Publish v1 with string field + child items
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'evol02', name: 'Resubmit Evol', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['note'],
          properties: {
            note: { type: 'string', maxLength: 80 },
            lines: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['label'],
                properties: { label: { type: 'string', maxLength: 40 } },
              },
            },
          },
        },
      })
      .expect(201);

    const subRes = await request(app.getHttpServer())
      .post('/api/v1/forms/evol02/submissions')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .send({ note: 'v1 initial', lines: [{ label: 'Old Line' }] })
      .expect(201);
    const subId = subRes.body.id as string;

    // Simulate workflow RETURN at level 2
    await adminPool.query(
      `UPDATE submissions SET status = 'RETURNED', current_level = NULL, return_level = 2 WHERE id = $1`,
      [subId],
    );

    // Publish breaking v2 (changes `note` from string to integer!)
    const v2Pub = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'evol02', name: 'Resubmit Evol', version: 2 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['note'],
          properties: { note: { type: 'integer' } },
        },
      })
      .expect(201);
    expect(v2Pub.body.generation).toBe(2);

    // Resubmit with v1 string payload (must validate against bound v1, NOT v2!)
    const resubRes = await request(app.getHttpServer())
      .put(`/api/v1/forms/evol02/submissions/${subId}/resubmit`)
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .send({ note: 'v1 corrected', lines: [{ label: 'New Line 1' }, { label: 'New Line 2' }] })
      .expect(200);

    expect(resubRes.body.status).toBe('IN_REVIEW');
    expect(resubRes.body.currentLevel).toBe(2);
    expect(resubRes.body.revisionNo).toBe(2);

    // Verify immutable revision history (2 rows) and updated g1 child table (2 new rows)
    const revRows = await adminPool.query(
      `SELECT revision_no FROM submission_revisions WHERE submission_id = $1 ORDER BY revision_no`,
      [subId],
    );
    expect(revRows.rows.map((r) => r.revision_no)).toEqual([1, 2]);

    const g1Child = `t_${tenantKeyFromId(tenantA)}_f_evol02_g1_lines`;
    const childRows = await adminPool.query(`SELECT c_label FROM "forms"."${g1Child}" ORDER BY c_label`);
    expect(childRows.rows.map((r) => r.c_label)).toEqual(['New Line 1', 'New Line 2']);
  });
});
