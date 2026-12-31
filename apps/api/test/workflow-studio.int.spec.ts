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
import { FormStudioController } from '../src/studio/studio.controller';
import { FormStudioService, STUDIO_TOKENS } from '../src/studio/studio.service';

describe('Phase P9: Studio Org Directory & Live Workflow Verification (Testcontainers)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let appDb: Kysely<Database>;
  let app: INestApplication;

  let tokenAdminA: string;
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
    const appUrl = adminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_app:dev_app_pw@');
    appPool = new Pool({ connectionString: appUrl });
    appDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });

    const tA = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('wf_a', 'Workflow Tenant A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('wf_b', 'Workflow Tenant B') RETURNING id`,
    );
    const tenantA = tA.rows[0]!.id;
    const tenantB = tB.rows[0]!.id;

    // Seed Tenant A departments & designations
    const depA = await adminPool.query<{ id: string }>(
      `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'REV', 'Revenue') RETURNING id`,
      [tenantA],
    );
    const desClerk = await adminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'CLERK', 'Clerk') RETURNING id`,
      [tenantA],
    );
    const desTahsildar = await adminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'TAHSILDAR', 'Tahsildar') RETURNING id`,
      [tenantA],
    );
    const desCollector = await adminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'COLLECTOR', 'Collector') RETURNING id`,
      [tenantA],
    );

    // Seed Tenant B departments & designations (must remain invisible to Tenant A)
    const depB = await adminPool.query<{ id: string }>(
      `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'EDU', 'Education') RETURNING id`,
      [tenantB],
    );
    const desDean = await adminPool.query<{ id: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES ($1, 'DEAN', 'Dean') RETURNING id`,
      [tenantB],
    );

    // Identities
    const uAdminA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('wf-admin@a.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uAppA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('wf-app@a.gov', 'x', 'Applicant A') RETURNING id`,
    );
    const uClerkA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('wf-clerk@a.gov', 'x', 'Clerk A') RETURNING id`,
    );
    const uTahA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('wf-tah@a.gov', 'x', 'Tahsildar A') RETURNING id`,
    );
    const uDisabledCol = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name, status) VALUES ('wf-col@a.gov', 'x', 'Disabled Collector', 'disabled') RETURNING id`,
    );
    const uDeanB = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('wf-dean@b.gov', 'x', 'Dean B') RETURNING id`,
    );

    // Memberships
    const m1 = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role, department_id) VALUES
       ($1, $2, 'tenant_admin', $4),
       ($1, $3, 'applicant', $4)
       RETURNING id`,
      [tenantA, uAdminA.rows[0]!.id, uAppA.rows[0]!.id, depA.rows[0]!.id],
    );
    const m2 = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id) VALUES
       ($1, $2, 'officer', $5, $6),
       ($1, $3, 'officer', $5, $7),
       ($1, $4, 'officer', $5, $8)
       RETURNING id`,
      [
        tenantA,
        uClerkA.rows[0]!.id,
        uTahA.rows[0]!.id,
        uDisabledCol.rows[0]!.id,
        depA.rows[0]!.id,
        desClerk.rows[0]!.id,
        desTahsildar.rows[0]!.id,
        desCollector.rows[0]!.id,
      ],
    );
    await adminPool.query(
      `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id) VALUES
       ($1, $2, 'officer', $3, $4)`,
      [tenantB, uDeanB.rows[0]!.id, depB.rows[0]!.id, desDean.rows[0]!.id],
    );

    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwt = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'test-k1',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwt.signAccessToken({
      sub: uAdminA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: m1.rows[0]!.id,
      role: 'tenant_admin',
    });
    tokenApplicantA = await jwt.signAccessToken({
      sub: uAppA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: m1.rows[1]!.id,
      role: 'applicant',
    });
    tokenOfficerA = await jwt.signAccessToken({
      sub: uClerkA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: m2.rows[0]!.id,
      role: 'officer',
    });

    const modRef = await Test.createTestingModule({
      controllers: [FormStudioController],
      providers: [
        FormStudioService,
        { provide: STUDIO_TOKENS.APP_DB, useValue: appDb },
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
    await adminPool?.end();
    await container?.stop();
  });

  it('returns tenant-isolated org directory and accurate active officer counts under forced RLS', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/studio/org-directory')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    const body = res.body as {
      departments: Array<{ code: string }>;
      designations: Array<{ code: string }>;
      officerCountsByDesignation: Record<string, number>;
    };

    expect(body.departments.map((d) => d.code)).toEqual(['REV']);
    expect(body.designations.map((d) => d.code).sort()).toEqual(['CLERK', 'COLLECTOR', 'TAHSILDAR']);
    expect(body.officerCountsByDesignation).toEqual({ CLERK: 1, TAHSILDAR: 1 });
  });

  it('verifies valid 1..N workflows and returns E_NO_ASSIGNEE_LEVEL_<k> when active officer count is 0', async () => {
    const validRes = await request(app.getHttpServer())
      .post('/api/v1/studio/workflow/verify')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        workflow: {
          levels: [
            { level: 1, name: 'Clerk Check', designationCode: 'CLERK', departmentScope: 'submission_department' },
            { level: 2, name: 'Tahsildar Signoff', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' },
          ],
        },
      })
      .expect(201);

    expect(validRes.body).toEqual({
      ok: true,
      levels: [
        { level: 1, designationCode: 'CLERK', departmentScope: 'submission_department', activeCount: 1 },
        { level: 2, designationCode: 'TAHSILDAR', departmentScope: 'submission_department', activeCount: 1 },
      ],
      errors: [],
    });

    const blockedRes = await request(app.getHttpServer())
      .post('/api/v1/studio/workflow/verify')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        workflow: {
          levels: [
            { level: 1, name: 'Clerk Check', designationCode: 'CLERK', departmentScope: 'submission_department' },
            { level: 2, name: 'Collector Final', designationCode: 'COLLECTOR', departmentScope: 'any_department' },
          ],
        },
      })
      .expect(201);

    expect(blockedRes.body.ok).toBe(false);
    expect(blockedRes.body.levels[1].activeCount).toBe(0);
    expect(blockedRes.body.errors[0].code).toBe('E_NO_ASSIGNEE_LEVEL_2');
  });

  it('blocks non-admin roles (applicant and officer) with 403', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/studio/org-directory')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/studio/workflow/verify')
      .set('Authorization', `Bearer ${tokenOfficerA}`)
      .send({
        workflow: {
          levels: [{ level: 1, name: 'Clerk', designationCode: 'CLERK', departmentScope: 'submission_department' }],
        },
      })
      .expect(403);
  });
});
