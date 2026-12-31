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

describe('Phase P7: Form Studio Drafts CRUD, Forced RLS & Audit (Testcontainers)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let appDb: Kysely<Database>;
  let app: INestApplication;

  let tenantA: string;
  let tenantB: string;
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
    const appUrl = adminUrl.replace(/postgres:\/\/[^@]+@/, 'postgres://formflow_app:dev_app_pw@');
    appPool = new Pool({ connectionString: appUrl });
    appDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });

    const tA = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('st_a', 'Studio A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('st_b', 'Studio B') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;
    tenantB = tB.rows[0]!.id;

    const uA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('st-a@example.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uB = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('st-b@example.gov', 'x', 'Admin B') RETURNING id`,
    );

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p7-studio-kid',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwtService.signAccessToken({
      sub: uA.rows[0]!.id,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000a1',
    });
    tokenAdminB = await jwtService.signAccessToken({
      sub: uB.rows[0]!.id,
      tenantId: tenantB,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000b1',
    });
    tokenApplicantA = await jwtService.signAccessToken({
      sub: uA.rows[0]!.id,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-0000000000a2',
    });
    tokenOfficerA = await jwtService.signAccessToken({
      sub: uA.rows[0]!.id,
      tenantId: tenantA,
      role: 'officer',
      membershipId: '00000000-0000-0000-0000-0000000000a3',
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [FormStudioController],
      providers: [
        FormStudioService,
        AuthGuard,
        { provide: STUDIO_TOKENS.APP_DB, useValue: appDb },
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
    await adminPool?.end();
    await container?.stop();
  });

  it('enforces tenant_admin RBAC, CRUD, 409 on duplicate code, forced RLS, and 404 cross-tenant', async () => {
    const payload = {
      code: 'draft01',
      name: 'Draft Form',
      builderModel: { code: 'draft01', name: 'Draft Form', version: 1, fields: [] },
    };

    // Non-admins blocked (403)
    await request(app.getHttpServer())
      .post('/api/v1/studio/drafts')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send(payload)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/studio/drafts')
      .set('Authorization', `Bearer ${tokenOfficerA}`)
      .expect(403);

    // Create in Tenant A
    const created = await request(app.getHttpServer())
      .post('/api/v1/studio/drafts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send(payload)
      .expect(201);
    const draftId = created.body.id as string;

    // Duplicate code in Tenant A -> 409 Conflict (never 500)
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/studio/drafts')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send(payload)
      .expect(409);
    expect(dupRes.body.code).toBe('E_DRAFT_CODE_EXISTS');

    // Same code in Tenant B succeeds independently
    await request(app.getHttpServer())
      .post('/api/v1/studio/drafts')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send(payload)
      .expect(201);

    // Cross-tenant GET/PUT/DELETE returns 404
    await request(app.getHttpServer())
      .get(`/api/v1/studio/drafts/${draftId}`)
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .expect(404);
    await request(app.getHttpServer())
      .put(`/api/v1/studio/drafts/${draftId}`)
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .send(payload)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/studio/drafts/${draftId}`)
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .expect(404);

    // Update & Delete in Tenant A
    const updated = await request(app.getHttpServer())
      .put(`/api/v1/studio/drafts/${draftId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ ...payload, name: 'Updated Draft' })
      .expect(200);
    expect(updated.body.name).toBe('Updated Draft');

    await request(app.getHttpServer())
      .delete(`/api/v1/studio/drafts/${draftId}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    // Verify form_drafts has RLS enabled & forced and audit_logs recorded draft.saved + draft.deleted
    const rlsRes = await adminPool.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'form_drafts'`,
    );
    expect(rlsRes.rows[0]?.relrowsecurity).toBe(true);
    expect(rlsRes.rows[0]?.relforcerowsecurity).toBe(true);

    const audits = await adminPool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE tenant_id = $1 ORDER BY seq_num`,
      [tenantA],
    );
    expect(audits.rows.map((r) => r.action)).toEqual(['draft.saved', 'draft.saved', 'draft.deleted']);
  });
});
