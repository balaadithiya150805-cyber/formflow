import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import cookieParser from 'cookie-parser';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import request from 'supertest';
import { AuditController } from '../src/audit/audit.controller';
import { AUDIT_TOKENS, AuditService } from '../src/audit/audit.service';
import { appendAuditEventInTx } from '../src/audit/audit-writer';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { runMigrations } from '../src/db/migrator';
import { withTenantContext } from '../src/db/tenant-context';
import type { Database } from '../src/db/types';

describe('Phase P5: Append-Only Audit Log & Tamper Detection (RQ-16)', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let adminPool: Pool;
  let appPool: Pool;
  let appDb: Kysely<Database>;
  let app: INestApplication;
  let tenantA: string;
  let adminUserA: string;
  let tokenAdminA: string;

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
      `INSERT INTO tenants (code, name) VALUES ('audit_a', 'Audit Dept') RETURNING id`,
    );
    tenantA = tA.rows[0]!.id;

    const uA = await adminPool.query<{ id: string }>(
      `INSERT INTO identities (email, password_hash, display_name) VALUES ('audit-admin@example.gov', 'x', 'Audit Admin') RETURNING id`,
    );
    adminUserA = uA.rows[0]!.id;

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const jwtService = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'p5-audit-kid',
      accessTtlSeconds: 900,
    });

    tokenAdminA = await jwtService.signAccessToken({
      sub: adminUserA,
      tenantId: tenantA,
      role: 'tenant_admin',
      membershipId: '00000000-0000-0000-0000-000000000001',
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [AuditController],
      providers: [
        AuditService,
        AuthGuard,
        { provide: AUDIT_TOKENS.APP_DB, useValue: appDb },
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

  it('blocks UPDATE/DELETE for formflow_app, verifies intact chain, and detects out-of-band tampering', async () => {
    // Write 3 chained audit events as formflow_app
    for (let i = 1; i <= 3; i++) {
      await withTenantContext(appDb, tenantA, (trx) =>
        appendAuditEventInTx(trx, {
          tenantId: tenantA,
          actorId: adminUserA,
          actorRole: 'tenant_admin',
          action: 'test.event',
          entityType: 'item',
          entityId: `item-${i}`,
          payload: { step: i },
        }),
      );
    }

    // (a) formflow_app cannot UPDATE or DELETE audit_logs
    await expect(
      withTenantContext(appDb, tenantA, (trx) =>
        sql`UPDATE audit_logs SET action = 'tampered' WHERE seq_num = 2`.execute(trx),
      ),
    ).rejects.toThrow();

    await expect(
      withTenantContext(appDb, tenantA, (trx) =>
        sql`DELETE FROM audit_logs WHERE seq_num = 2`.execute(trx),
      ),
    ).rejects.toThrow();

    // (b) GET /api/v1/audit/verify returns valid: true on intact chain
    const okRes = await request(app.getHttpServer())
      .get('/api/v1/audit/verify')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);
    expect(okRes.body).toEqual({ valid: true, count: 3 });

    // (c) Simulate rogue DBA bypassing trigger out-of-band and tampering with seq_num = 2
    await adminPool.query(`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable`);
    await adminPool.query(
      `UPDATE audit_logs SET payload_json = '{"step":999}'::jsonb WHERE tenant_id = $1 AND seq_num = 2`,
      [tenantA],
    );
    await adminPool.query(`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable`);

    const badRes = await request(app.getHttpServer())
      .get('/api/v1/audit/verify')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);
    expect(badRes.body.valid).toBe(false);
    expect(badRes.body.brokenAtSeq).toBe(2);
  });
});
