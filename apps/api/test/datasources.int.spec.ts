import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import http from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import cookieParser from 'cookie-parser';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { DatasourcesController } from '../src/datasources/datasources.controller';
import { DatasourcesService, DATASOURCES_TOKENS } from '../src/datasources/datasources.service';
import { RedisCacheService } from '../src/datasources/redis-cache.service';
import { runMigrations } from '../src/db/migrator';
import type { Database } from '../src/db/types';
import { RuntimeFormsController } from '../src/runtime-forms/runtime-forms.controller';
import { RuntimeFormsService } from '../src/runtime-forms/runtime-forms.service';
import { SchemaHubController } from '../src/schema-hub/schema-hub.controller';
import { SCHEMA_HUB_TOKENS, SchemaHubService } from '../src/schema-hub/schema-hub.service';

describe('Phase P10A: x-datasource Connectors, Redis Cache, SSRF Guard & Filing Snapshots (Testcontainers)', () => {
  let pgContainer: StartedPostgreSqlContainer | undefined;
  let redisContainer: StartedRedisContainer;
  let mockServer: http.Server;
  let mockUrl: string;
  let restHits = 0;

  let adminPool: Pool;
  let appPool: Pool;
  let ddlPool: Pool;
  let appDb: Kysely<Database>;
  let ddlDb: Kysely<Database>;
  let app: INestApplication;

  let tokenAdminA: string;
  let tokenAppA: string;

  beforeAll(async () => {
    redisContainer = await new RedisContainer('redis:7-alpine').start();
    process.env.REDIS_URL = redisContainer.getConnectionUrl();

    mockServer = http.createServer((_req, res) => {
      restHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          { code: 'CH', title: 'Chennai' },
          { code: 'MD', title: 'Madurai' },
        ]),
      );
    });
    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const addr = mockServer.address() as { port: number };
    mockUrl = `http://127.0.0.1:${addr.port}/districts`;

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
      `INSERT INTO tenants (code, name) VALUES ('ds_a', 'Datasource A') RETURNING id`,
    );
    const tenantA = tA.rows[0]!.id;

    const uAdminA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('ds-admin@a.gov', 'x', 'Admin A') RETURNING id`,
    );
    const uAppA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('ds-app@a.gov', 'x', 'App A') RETURNING id`,
    );
    const mA = await adminPool.query<{ id: string }>(
      `INSERT INTO memberships (tenant_id, identity_id, role) VALUES
       ($1, $2, 'tenant_admin'), ($1, $3, 'applicant') RETURNING id`,
      [tenantA, uAdminA.rows[0]!.id, uAppA.rows[0]!.id],
    );

    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwt = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'ds-k1',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwt.signAccessToken({
      sub: uAdminA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[0]!.id,
      role: 'tenant_admin',
    });
    tokenAppA = await jwt.signAccessToken({
      sub: uAppA.rows[0]!.id,
      tenantId: tenantA,
      membershipId: mA.rows[1]!.id,
      role: 'applicant',
    });

    const modRef = await Test.createTestingModule({
      controllers: [DatasourcesController, SchemaHubController, RuntimeFormsController],
      providers: [
        RedisCacheService,
        DatasourcesService,
        SchemaHubService,
        RuntimeFormsService,
        { provide: DATASOURCES_TOKENS.APP_DB, useValue: appDb },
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
    delete process.env.ALLOW_PRIVATE_DATASOURCE_URLS_FOR_TEST;
    delete process.env.REDIS_URL;
    await app?.close();
    await appDb?.destroy();
    await ddlDb?.destroy();
    await adminPool?.end();
    mockServer?.close();
    await pgContainer?.stop();
    await redisContainer?.stop();
  });

  it('blocks SSRF targets (169.254.169.254 and 127.0.0.1) on REST datasource creation', async () => {
    delete process.env.ALLOW_PRIVATE_DATASOURCE_URLS_FOR_TEST;

    const metaRes = await request(app.getHttpServer())
      .post('/api/v1/studio/datasources')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        code: 'ssrf1',
        name: 'Metadata Attack',
        kind: 'rest',
        config: { url: 'http://169.254.169.254/latest/meta-data/' },
      })
      .expect(400);
    expect(metaRes.body.code).toBe('E_SSRF_BLOCKED');

    const loopRes = await request(app.getHttpServer())
      .post('/api/v1/studio/datasources')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        code: 'ssrf2',
        name: 'Loopback Attack',
        kind: 'rest',
        config: { url: 'http://127.0.0.1:9999/secret' },
      })
      .expect(400);
    expect(loopRes.body.code).toBe('E_SSRF_BLOCKED');
  });

  it('caches CSV/REST options in Redis and freezes filing-time _snapshots even after datasource deletion', async () => {
    // 1. CSV datasource (with formula-injection prefix sanitized)
    await request(app.getHttpServer())
      .post('/api/v1/studio/datasources')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        code: 'taluks',
        name: 'Taluk Master',
        kind: 'csv',
        config: { csv: 'value,label\nT1,Ambattur\nT2,=cmd|calc' },
        cacheTtlSeconds: 60,
      })
      .expect(201);

    const csv1 = await request(app.getHttpServer())
      .get('/api/v1/datasources/taluks/options')
      .set('Authorization', `Bearer ${tokenAppA}`)
      .expect(200);
    expect(csv1.body.cacheHit).toBe(false);
    expect(csv1.body.options).toEqual([
      { value: 'T1', label: 'Ambattur' },
      { value: 'T2', label: "'=cmd|calc" },
    ]);

    const csv2 = await request(app.getHttpServer())
      .get('/api/v1/datasources/taluks/options')
      .set('Authorization', `Bearer ${tokenAppA}`)
      .expect(200);
    expect(csv2.body.cacheHit).toBe(true);

    // 2. REST datasource (with explicit test-only flag for local mock server)
    process.env.ALLOW_PRIVATE_DATASOURCE_URLS_FOR_TEST = 'true';
    const createdRest = await request(app.getHttpServer())
      .post('/api/v1/studio/datasources')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        code: 'districts',
        name: 'Districts API',
        kind: 'rest',
        config: { url: mockUrl, valueField: 'code', labelField: 'title' },
        cacheTtlSeconds: 60,
      })
      .expect(201);

    const rest1 = await request(app.getHttpServer())
      .get('/api/v1/datasources/districts/options')
      .set('Authorization', `Bearer ${tokenAppA}`)
      .expect(200);
    expect(rest1.body.cacheHit).toBe(false);
    expect(rest1.body.options).toEqual([
      { value: 'CH', label: 'Chennai' },
      { value: 'MD', label: 'Madurai' },
    ]);
    expect(restHits).toBe(1);

    // 3. Publish form using x-datasource and submit (verifying _snapshots)
    await request(app.getHttpServer())
      .post('/api/v1/hub/publish')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        manifest: { specVersion: '0.1.0', code: 'dsform01', name: 'DS Form', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['district'],
          properties: {
            district: {
              type: 'string',
              'x-datasource': { datasourceCode: 'districts', valueField: 'code', labelField: 'title' },
            },
          },
        },
      })
      .expect(201);

    const subRes = await request(app.getHttpServer())
      .post('/api/v1/forms/dsform01/submissions')
      .set('Authorization', `Bearer ${tokenAppA}`)
      .send({ district: 'CH', _snapshots: { district: { value: 'FAKE', label: 'Forged' } } })
      .expect(201);

    // Delete the datasource completely
    await request(app.getHttpServer())
      .delete(`/api/v1/studio/datasources/${createdRest.body.id as string}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    // Historical submission retains the server-captured snapshot
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subRes.body.id as string}`)
      .set('Authorization', `Bearer ${tokenAppA}`)
      .expect(200);

    expect(detailRes.body.payload.district).toBe('CH');
    expect(detailRes.body.payload._snapshots.district.label).toBe('Chennai');
    expect(detailRes.body.payload._snapshots.district.value).toBe('CH');
  });
});
