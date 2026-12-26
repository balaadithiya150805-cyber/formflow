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

describe('Phase P8: Multilingual Label Coverage Gate & Versioned Bundles (Testcontainers)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;

  let tenantA: string;
  let tenantB: string;
  let tokenAdminA: string;
  let tokenAdminB: string;
  let tokenApplicantA: string;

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
      `INSERT INTO tenants (code, name) VALUES ('lbl_a', 'Labels A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('lbl_b', 'Labels B') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;
    tenantB = tB.rows[0]!.id;

    const uA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('lbl-a@example.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uApp = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('lbl-app@example.gov', 'x', 'Applicant A') RETURNING id`,
    );
    const uB = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('lbl-b@example.gov', 'x', 'Admin B') RETURNING id`,
    );

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p8-lbl-kid',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwtService.signAccessToken({
      sub: uA.rows[0]!.id,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-0000000000a1',
    });
    tokenApplicantA = await jwtService.signAccessToken({
      sub: uApp.rows[0]!.id,
      tenantId: tenantA,
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-0000000000a2',
    });
    tokenAdminB = await jwtService.signAccessToken({
      sub: uB.rows[0]!.id,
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

  it('blocks publish on missing ta/hi labels, then allows independent label bundle updates without DDL', async () => {
    // 1. Missing 'ta' field label -> blocked with E_MISSING_LABEL_KEY
    const blocked = await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: {
          specVersion: '0.1.0',
          code: 'mlform01',
          name: 'Multilingual Form',
          version: 1,
          languages: ['en', 'ta'],
        },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['full_name'],
          properties: { full_name: { type: 'string', maxLength: 80 } },
        },
        labels: {
          en: { 'form.title': 'Multilingual Form', 'field.full_name.label': 'Full Name' },
          ta: { 'form.title': 'படிவம்' },
        },
      })
      .expect(400);
    expect(blocked.body.code).toBe('E_PACKAGE_INVALID');
    expect(blocked.body.details.some((d: { code: string }) => d.code === 'E_MISSING_LABEL_KEY')).toBe(true);

    // 2. Complete en + ta -> publishes cleanly
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: {
          specVersion: '0.1.0',
          code: 'mlform01',
          name: 'Multilingual Form',
          version: 1,
          languages: ['en', 'ta'],
        },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['full_name'],
          properties: { full_name: { type: 'string', maxLength: 80 } },
        },
        labels: {
          en: { 'form.title': 'Multilingual Form', 'field.full_name.label': 'Full Name' },
          ta: { 'form.title': 'படிவம் v1', 'field.full_name.label': 'முழு பெயர்' },
        },
      })
      .expect(201);

    // 3. Unsupported :lang -> 400, non-admin -> 403, cross-tenant -> 404
    await request(app.getHttpServer())
      .put('/api/v1/forms/mlform01/versions/1/labels/fr')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ 'form.title': 'x', 'field.full_name.label': 'y' })
      .expect(400);

    await request(app.getHttpServer())
      .put('/api/v1/forms/mlform01/versions/1/labels/ta')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send({ 'form.title': 'x', 'field.full_name.label': 'y' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/forms/mlform01/versions/1/labels')
      .set('Authorization', `Bearer ${tokenAdminB}`)
      .expect(404);

    // 4. Independent label update bumps bundle_version to 2 without changing form_versions
    const updRes = await request(app.getHttpServer())
      .put('/api/v1/forms/mlform01/versions/1/labels/ta')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        'form.title': 'புதிய தமிழ் படிவம்',
        'field.full_name.label': 'விண்ணப்பதாரர் பெயர்',
      })
      .expect(200);
    expect(updRes.body.bundleVersion).toBe(2);

    // 5. Runtime fetch with ?lang=ta returns updated bundle_version 2
    const getTa = await request(app.getHttpServer())
      .get('/api/v1/forms/mlform01?lang=ta')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .expect(200);
    expect(getTa.body.name).toBe('புதிய தமிழ் படிவம்');
    expect(getTa.body.labels.ta['field.full_name.label']).toBe('விண்ணப்பதாரர் பெயர்');

    // 6. Verify submission detail ?lang=ta also resolves Tamil labels
    const sub = await request(app.getHttpServer())
      .post('/api/v1/forms/mlform01/submissions')
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .send({ full_name: 'Arun' })
      .expect(201);

    const subTa = await request(app.getHttpServer())
      .get(`/api/v1/submissions/${sub.body.id}?lang=ta`)
      .set('Authorization', `Bearer ${tokenApplicantA}`)
      .expect(200);
    expect(subTa.body.formName).toBe('புதிய தமிழ் படிவம்');
    expect(subTa.body.labels.ta['field.full_name.label']).toBe('விண்ணப்பதாரர் பெயர்');
  });
});
