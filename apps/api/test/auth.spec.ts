import { generateKeyPairSync } from 'node:crypto';
import { Argon2PasswordHasher } from '../src/platform/argon2-password-hasher';
import { JwtTokenService } from '../src/auth/jwt-token.service';
import { authorizeAction } from '../src/auth/rbac.policy';

describe('Auth, PasswordHasher, JWT, and RBAC Policies (RQ-03)', () => {
  it('hashes and verifies passwords with Argon2id and rejects >128 chars', async () => {
    const hasher = new Argon2PasswordHasher({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const hash = await hasher.hash('correct-horse-battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await hasher.verify(hash, 'correct-horse-battery')).toBe(true);
    expect(await hasher.verify(hash, 'wrong-password')).toBe(false);
    await expect(hasher.hash('a'.repeat(129))).rejects.toThrow(/128/);
  });

  it('signs and verifies asymmetric JWT access tokens with kid header', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const tokens = new JwtTokenService({
      privateKeyPem: privateKey,
      publicKeyPem: publicKey,
      keyId: 'test-kid-1',
      accessTtlSeconds: 900,
    });

    const jwt = await tokens.signAccessToken({
      sub: '00000000-0000-0000-0000-000000000001',
      tenantId: '00000000-0000-0000-0000-000000000002',
      role: 'applicant',
      membershipId: '00000000-0000-0000-0000-000000000003',
    });

    const payload = await tokens.verifyAccessToken(jwt);
    expect(payload.sub).toBe('00000000-0000-0000-0000-000000000001');
    expect(payload.tenantId).toBe('00000000-0000-0000-0000-000000000002');
    expect(payload.role).toBe('applicant');
  });

  it('enforces RBAC role matrix and blocks self-approval', () => {
    expect(authorizeAction({ role: 'tenant_admin', actorId: 'u1' }, 'form:publish')).toBe(true);
    expect(authorizeAction({ role: 'officer', actorId: 'u1' }, 'form:publish')).toBe(false);
    expect(authorizeAction({ role: 'applicant', actorId: 'u1' }, 'form:publish')).toBe(false);

    expect(
      authorizeAction({ role: 'officer', actorId: 'u1' }, 'task:act', { submitterId: 'u1' }),
    ).toBe(false);
    expect(
      authorizeAction({ role: 'officer', actorId: 'u2' }, 'task:act', { submitterId: 'u1' }),
    ).toBe(true);
  });
});
