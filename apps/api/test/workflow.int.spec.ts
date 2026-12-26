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
import { SCHEMA_HUB_TOKENS, SchemaHubService } from '../src/schema-hub/schema-hub.service';
import { WorkflowController } from '../src/workflow/workflow.controller';
import { WORKFLOW_TOKENS, WorkflowService } from '../src/workflow/workflow.service';

describe('Phase P5: Workflow Publish Gate, Inbox, Concurrency & Return-to-Same-Level (RQ-12..RQ-15)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;

  let tenantA: string;
  let deptA: string;
  let tokenAdminA: string;
  let tokenApplicantA: string;
  let tokenClerkA: string;
  let tokenClerkAsApplicant: string;
  let tokenClerk2A: string;
  let tokenTahsildarA: string;

  beforeAll(async () => {
    let adminUrl = process.env.DATABASE_ADMIN_URL;
    if (!adminUrl) {
      container = await new PostgreSqlContainer('postgres:16-alpine').start();
      adminUrl = container.getConnectionUri();
    }
    await runMigrations(adminUrl);

    adminPool = new Pool({ connectionString: adminUrl });
    const appUrl = adminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_app:dev_app_pw@');
    const ddlUrl = adminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_ddl:dev_ddl_pw@');

    appPool = new Pool({ connectionString: appUrl });
    ddlPool = new Pool({ connectionString: ddlUrl });
    appDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });
    ddlDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: ddlPool }) });

    const tA = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('wf_a', 'Workflow Dept A') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;

    const dA = await adminPool.query<{ id: string }>(
      `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'rev', 'Revenue') RETURNING id`,
      [tenantA],
    );
    deptA = dA.rows[0]!.id;

    const desigs = await adminPool.query<{ id: string; code: string }>(
      `INSERT INTO designations (tenant_id, code, name) VALUES
         ($1, 'CLERK', 'Clerk'),
         ($1, 'TAHSILDAR', 'Tahsildar'),
         ($1, 'EMPTY_ROLE', 'Empty Role')
       RETURNING id, code`,
      [tenantA],
    );
    const desigMap = new Map(desigs.rows.map((r) => [r.code, r.id]));

    const mkUser = async (email: string, name: string) => {
      const r = await adminPool.query<{ id: string }>(
        `INSERT INTO identities (email, password_hash, display_name) VALUES ($1, 'x', $2) RETURNING id`,
        [email, name],
      );
      return r.rows[0]!.id;
    };

    const adminId = await mkUser('wf-admin@example.gov', 'Admin');
    const applicantId = await mkUser('wf-app@example.gov', 'Applicant');
    const clerk1Id = await mkUser('wf-clerk1@example.gov', 'Clerk 1');
    const clerk2Id = await mkUser('wf-clerk2@example.gov', 'Clerk 2');
    const tahId = await mkUser('wf-tah@example.gov', 'Tahsildar');

    await adminPool.query(
      `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id) VALUES
         ($1, $2, 'tenant_admin', $7, NULL),
         ($1, $3, 'applicant', $7, NULL),
         ($1, $4, 'officer', $7, $8),
         ($1, $5, 'officer', $7, $8),
         ($1, $6, 'officer', $7, $9)`,
      [
        tenantA,
        adminId,
        applicantId,
        clerk1Id,
        clerk2Id,
        tahId,
        deptA,
        desigMap.get('CLERK'),
        desigMap.get('TAHSILDAR'),
      ],
    );

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p5-wf-kid',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwtService.signAccessToken({
      sub: adminId,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-000000000001',
    });
    tokenApplicantA = await jwtService.signAccessToken({
      sub: applicantId,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-000000000002',
    });
    tokenClerkA = await jwtService.signAccessToken({
      sub: clerk1Id,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-000000000003',
    });
    tokenClerkAsApplicant = await jwtService.signAccessToken({
      sub: clerk1Id,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-000000000006',
    });
    tokenClerk2A = await jwtService.signAccessToken({
      sub: clerk2Id,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-000000000004',
    });
    tokenTahsildarA = await jwtService.signAccessToken({
      sub: tahId,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-000000000005',
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [SchemaHubController, RuntimeFormsController, WorkflowController],
      providers: [
        SchemaHubService,
        RuntimeFormsService,
        WorkflowService,
        AuthGuard,
        { provide: SCHEMA_HUB_TOKENS.APP_DB, useValue: appDb },
        { provide: SCHEMA_HUB_TOKENS.DDL_DB, useValue: ddlDb },
        { provide: RUNTIME_TOKENS.APP_DB, useValue: appDb },
        { provide: WORKFLOW_TOKENS.APP_DB, useValue: appDb },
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

  it('blocks publish with E_NO_ASSIGNEE_LEVEL_k when a workflow level has zero active officers', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'emptywf', name: 'Empty Pool', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { title: { type: 'string' } },
        },
        workflow: {
          levels: [
            { level: 1, name: 'L1', designationCode: 'CLERK' },
            { level: 2, name: 'L2', designationCode: 'EMPTY_ROLE' },
          ],
        },
      })
      .expect(400);

    expect(res.body.code).toBe('E_NO_ASSIGNEE_LEVEL_2');
  });

  it('runs L1 Approve -> L2 Return -> Applicant Resubmit (lands at L2) -> L2 Approve, plus concurrency & SoD checks', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'wfcert01', name: 'Certificate', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['applicant_name'],
          properties: { applicant_name: { type: 'string', maxLength: 80 } },
        },
        workflow: {
          levels: [
            { level: 1, name: 'Clerk Check', designationCode: 'CLERK' },
            { level: 2, name: 'Final Signoff', designationCode: 'TAHSILDAR' },
          ],
        },
      })
      .expect(201);

    // Applicant submits
    const subRes = await request(app.getHttpServer())
      .post('/api/v1/forms/wfcert01/submissions')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send({ applicant_name: 'Kiran' })
      .expect(201);
    const subId = subRes.body.id as string;

    // L1 Clerk sees it in inbox; L2 Tahsildar does not
    const clerkInbox = await request(app.getHttpServer())
      .get('/api/v1/tasks/inbox')
      .set('Authorization', `Bearer ${tokenClerkA}`)
      .expect(200);
    expect(clerkInbox.body.items.some((i: { id: string }) => i.id === subId)).toBe(true);

    const tahInboxBefore = await request(app.getHttpServer())
      .get('/api/v1/tasks/inbox')
      .set('Authorization', `Bearer ${tokenTahsildarA}`)
      .expect(200);
    expect(tahInboxBefore.body.items.some((i: { id: string }) => i.id === subId)).toBe(false);

    // Wrong-level officer (L2) cannot act at L1 (403)
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/actions`)
      .set('Authorization', `Bearer ${tokenTahsildarA}`)
      .send({ action: 'APPROVE' })
      .expect(403);

    // Concurrent double-approve at L1 by two Clerks: one wins (200), one gets 409/403
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/submissions/${subId}/actions`)
        .set('Authorization', `Bearer ${tokenClerkA}`)
        .send({ action: 'APPROVE', remarks: 'L1 ok' }),
      request(app.getHttpServer())
        .post(`/api/v1/submissions/${subId}/actions`)
        .set('Authorization', `Bearer ${tokenClerk2A}`)
        .send({ action: 'APPROVE', remarks: 'L1 ok' }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 403]); // second transaction sees current_level=2 and fails L1 designation check (or 409 if terminal)

    // L2 Tahsildar returns for correction
    const retRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/actions`)
      .set('Authorization', `Bearer ${tokenTahsildarA}`)
      .send({ action: 'RETURN', remarks: 'Please add surname' })
      .expect(200);
    expect(retRes.body.status).toBe('RETURNED');
    expect(retRes.body.returnLevel).toBe(2);

    // Applicant resubmits -> must land directly at Level 2 (NOT Level 1!)
    const resubRes = await request(app.getHttpServer())
      .put(`/api/v1/forms/wfcert01/submissions/${subId}/resubmit`)
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send({ applicant_name: 'Kiran Rao' })
      .expect(200);
    expect(resubRes.body.status).toBe('IN_REVIEW');
    expect(resubRes.body.currentLevel).toBe(2);

    // L2 Tahsildar gives final approval
    const finalRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/actions`)
      .set('Authorization', `Bearer ${tokenTahsildarA}`)
      .send({ action: 'APPROVE', remarks: 'Approved' })
      .expect(200);
    expect(finalRes.body.status).toBe('APPROVED');

    // Clerk self-submission (as applicant) cannot be self-approved (as officer) -> 403
    const clerkSub = await request(app.getHttpServer())
      .post('/api/v1/forms/wfcert01/submissions')
      .set('Authorization', `Bearer ${tokenClerkAsApplicant}`)
      .send({ applicant_name: 'Self' })
      .expect(201);
    const sodRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${clerkSub.body.id}/actions`)
      .set('Authorization', `Bearer ${tokenClerkA}`)
      .send({ action: 'APPROVE' })
      .expect(403);
    expect(sodRes.body.code).toBe('E_SELF_APPROVAL_FORBIDDEN');
  });
});
