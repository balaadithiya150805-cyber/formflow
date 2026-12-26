import { importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose';
import type { PlatformRole } from '@formflow/shared';

export interface AccessTokenClaims {
  sub: string;
  tenantId: string;
  role: PlatformRole;
  membershipId: string;
}

export interface JwtTokenConfig {
  privateKeyPem: string;
  publicKeyPem: string;
  keyId: string;
  accessTtlSeconds: number;
}

export class JwtTokenService {
  constructor(private readonly config: JwtTokenConfig) {}

  async signAccessToken(claims: AccessTokenClaims): Promise<string> {
    const privateKey = await importPKCS8(this.config.privateKeyPem, 'RS256');
    return new SignJWT({
      tenantId: claims.tenantId,
      role: claims.role,
      membershipId: claims.membershipId,
    })
      .setProtectedHeader({ alg: 'RS256', kid: this.config.keyId })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(`${this.config.accessTtlSeconds}s`)
      .sign(privateKey);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const publicKey = await importSPKI(this.config.publicKeyPem, 'RS256');
    const { payload } = await jwtVerify(token, publicKey, { algorithms: ['RS256'] });
    return {
      sub: String(payload.sub),
      tenantId: String(payload.tenantId),
      role: payload.role as PlatformRole,
      membershipId: String(payload.membershipId),
    };
  }
}
