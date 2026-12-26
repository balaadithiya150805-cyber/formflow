import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import { Controller, Get, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthController, AUTH_TOKENS } from '../src/auth/auth.controller';
import { AuthGuard, requireAction } from '../src/auth/auth.guard';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { Argon2PasswordHasher } from '../src/platform/argon2-password-hasher';

@Controller('test-protected')
@UseGuards(AuthGuard)
class TestProtectedController {
  @Get('publish')
  @UseGuards(requireAction('form:publish'))
  publishOnly() {
    return { ok: true };
  }
}

describe('Auth HTTP & Guards (Supertest)', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const jwtService = new JwtTokenService({
    privateKeyPem: privateKey,
    publicKeyPem: publicKey,
    keyId: 'test-kid-1',
    accessTtlSeconds: 900,
  });

  it('rejects unauthenticated /auth/me with 401 and enforces role policy with 403/200', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, TestProtectedController],
      providers: [
        { provide: AUTH_TOKENS.DB, useValue: {} },
        {
          provide: AUTH_TOKENS.HASHER,
          useValue: new Argon2PasswordHasher({ memoryCost: 19456, timeCost: 2, parallelism: 1 }),
        },
        { provide: AUTH_TOKENS.JWT, useValue: jwtService },
        { provide: AUTH_TOKENS.REFRESH, useValue: {} },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.init();

    // 1. Unauthenticated -> 401
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    // 2. Applicant calling form:publish -> 403
    const applicantToken = await jwtService.signAccessToken({
      sub: 'u1',
      tenantId: 't1',
      role: 'applicant',
      membershipId: 'm1',
    });
    await request(app.getHttpServer())
      .get('/api/v1/test-protected/publish')
      .set('Authorization', `Bearer ${applicantToken}`)
      .expect(403);

    // 3. Tenant admin calling form:publish -> 200
    const adminToken = await jwtService.signAccessToken({
      sub: 'u2',
      tenantId: 't1',
      role: 'tenant_admin',
      membershipId: 'm2',
    });
    await request(app.getHttpServer())
      .get('/api/v1/test-protected/publish')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // 4. /auth/me returns claims
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(meRes.body.user.role).toBe('tenant_admin');

    await app.close();
  });
});
