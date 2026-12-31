import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import cookieParser from 'cookie-parser';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { AttachmentsController } from '../src/attachments/attachments.controller';
import { AttachmentsService, ATTACHMENTS_TOKENS } from '../src/attachments/attachments.service';
import { MinioStorageService } from '../src/attachments/minio-storage.service';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { runMigrations } from '../src/db/migrator';
import type { Database } from '../src/db/types';
import { RuntimeFormsController } from '../src/runtime-forms/runtime-forms.controller';
import { RuntimeFormsService } from '../src/runtime-forms/runtime-forms.service';
import { SchemaHubController } from '../src/schema-hub/schema-hub.controller';
import { SCHEMA_HUB_TOKENS, SchemaHubService } from '../src/schema-hub/schema-hub.service';

describe('Phase P10A: MinIO Attachments, Magic Bytes & Anti-Hijack (Testcontainers)', () => {
  let pgContainer: StartedPostgreSqlContainer | undefined;
  let minioContainer: StartedTestContainer;
  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;

  let tokenAdminA: string;
  let tokenAppA1: string;
  let tokenAppA2: string;
  let tokenAppB: string;

  beforeAll(async () => {
    minioContainer = await new GenericContainer('bitnamilegacy/minio:latest')
      .withEnvironment({
        MINIO_ROOT_USER: 'formflow_minio',
        MINIO_ROOT_PASSWORD: 'formflow_minio_secret',
      })
      .withExposedPorts(9000)
      .withWaitStrategy(Wait.forHttp('/minio/health/live', 9000))
      .start();
    process.env.MINIO_ENDPOINT = `http://${minioContainer.getHost()}:${minioContainer.getMappedPort(9000)}`;
    process.env.MINIO_ACCESS_KEY = 'formflow_minio';
    process.env.MINIO_SECRET_KEY = 'formflow_minio_secret';
    process.env.MINIO_BUCKET = 'formflow-test-attachments';

    let adminUrl = process.env.DATABASE_ADMIN_URL;
    if (!adminUrl) {
      pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
      adminUrl = pgContainer.getConnectionUri();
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
      `INSERT INTO tenants (code, name) VALUES ('att_a', 'Attach A') RETURNING id`,
    );
    const tB = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (code, name) VALUES ('att_b', 'Attach B') RETURNING id`,
    );
    const tenantA = tA.rows[0]!.id;
    const tenantB = tB.rows[0]!.id;

    const uAdminA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('att-admin@a.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uAppA1 = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('att-u1@a.gov', 'x', 'App A1') RETURNING id`,
    );
    const uAppA2 = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('att-u2@a.gov', 'x', 'App A2') RETURNING id`,
    );
    const uAppB = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('att-u1@b.gov', 'x', 'App B') RETURNING id`,
    );

    const mA = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role) VALUES
       ($1, $2, 'tenant_admin'), ($1, $3, 'applicant'), ($1, $4, 'applicant') RETURNING id`,
      [tenantA, uAdminA.rows[0]!.id, uAppA1.rows[0]!.id, uAppA2.rows[0]!.id],
    );
    const mB = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role) VALUES ($1, $2, 'applicant') RETURNING id`,
      [tenantB, uAppB.rows[0]!.id],
    );

    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwt = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'att-k1',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwt.signAccessToken({
      sub: uAdminA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[0]!.id,
      role: 'tenant_admin',
    });
    tokenAppA1 = await jwt.signAccessToken({
      sub: uAppA1.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[1]!.id,
      role: 'applicant',
    });
    tokenAppA2 = await jwt.signAccessToken({
      sub: uAppA2.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[2]!.id,
      role: 'applicant',
    });
    tokenAppB = await jwt.signAccessToken({
      sub: uAppB.rows[0]!.id,
      tenantId: tenantB,
      membershipId: mB.rows[0]!.id,
      role: 'applicant',
    });

    const modRef = await Test.createTestingModule({
      controllers: [AttachmentsController, SchemaHubController, RuntimeFormsController],
      providers: [
        MinioStorageService,
        AttachmentsService,
        SchemaHubService,
        RuntimeFormsService,
        { provide: ATTACHMENTS_TOKENS.APP_DB, useValue: appDb },
        { provide: SCHEMA_HUB_TOKENS.DDL_DB, useValue: ddlDb },
        { provide: AUTH_TOKENS.JWT, useValue: jwt },
        AuthGuard,
      ],
    }).compile();

    app = modRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();

    // Publish a form with x-file
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'doc01', name: 'Doc Upload Form', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['doc_id'],
          properties: {
            doc_id: {
              type: 'string',
              format: 'uuid',
              'x-file': { accept: ['application/pdf', 'image/png'], maxSizeMb: 5 },
            },
          },
        },
      })
      .expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.destroy();
    await ddlDb?.destroy();
    await adminPool?.end();
    await pgContainer?.stop();
    await minioContainer?.stop();
  });

  it('uploads valid PDF to private MinIO, binds to submission, and issues safe presigned download URL', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', 'ascii');
    const uploadRes = await request(app.getHttpServer())
      .post('/api/v1/attachments/upload')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .field('formCode', 'doc01')
      .field('fieldKey', 'doc_id')
      .attach('file', pdfBytes, { filename: 'my report (1).pdf', contentType: 'application/pdf' })
      .expect(201);

    const attachmentId = uploadRes.body.id as string;
    expect(uploadRes.body.mime_type).toBe('application/pdf');
    expect(uploadRes.body.sha256_hex).toHaveLength(64);

    // Submit form referencing attachmentId
    await request(app.getHttpServer())
      .post('/api/v1/forms/doc01/submissions')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .send({ doc_id: attachmentId })
      .expect(201);

    // Presigned download URL works and sets Content-Disposition: attachment
    const dlRes = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}/download-url`)
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .expect(200);

    expect(dlRes.body.expiresInSeconds).toBe(120);
    const fetched = await fetch(dlRes.body.url as string);
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get('content-disposition')).toContain('attachment;');
    const downloadedBuf = Buffer.from(await fetched.arrayBuffer());
    expect(downloadedBuf.equals(pdfBytes)).toBe(true);

    // Cross-tenant download returns 404
    await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}/download-url`)
      .set('Authorization', `Bearer ${tokenAppB}`)
      .expect(404);
  });

  it('rejects spoofed MIME content and blocks same-tenant attachment hijacking', async () => {
    const spoofedHtml = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
    const spoofRes = await request(app.getHttpServer())
      .post('/api/v1/attachments/upload')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .field('formCode', 'doc01')
      .field('fieldKey', 'doc_id')
      .attach('file', spoofedHtml, { filename: 'evil.pdf', contentType: 'application/pdf' })
      .expect(400);
    expect(spoofRes.body.code).toBe('E_INVALID_FILE_MAGIC');

    // AppA1 uploads a valid PNG
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const upRes = await request(app.getHttpServer())
      .post('/api/v1/attachments/upload')
      .set('Authorization', `Bearer ${tokenAppA1}`)
      .field('formCode', 'doc01')
      .field('fieldKey', 'doc_id')
      .attach('file', pngBytes, { filename: 'photo.png', contentType: 'image/png' })
      .expect(201);

    // AppA2 (same tenant) attempts to hijack AppA1's attachment UUID
    const hijackRes = await request(app.getHttpServer())
      .post('/api/v1/forms/doc01/submissions')
      .set('Authorization', `Bearer ${tokenAppA2}`)
      .send({ doc_id: upRes.body.id })
      .expect(400);
    expect(hijackRes.body.code).toBe('E_ATTACHMENT_NOT_OWNED');
  });
});
