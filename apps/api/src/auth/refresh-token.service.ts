import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';

export interface IssuedRefreshToken {
  rawToken: string;
  familyId: string;
  expiresAt: Date;
}

export interface RotatedRefreshToken extends IssuedRefreshToken {
  identityId: string;
  tenantId: string;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

export class RefreshTokenService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly ttlDays: number,
  ) {}

  async issue(identityId: string, tenantId: string, familyId = randomUUID()): Promise<IssuedRefreshToken> {
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + this.ttlDays * 24 * 60 * 60 * 1000);

    await withTenantContext(this.db, tenantId, async (trx) => {
      await trx
        .insertInto('refresh_tokens')
        .values({
          identity_id: identityId,
          tenant_id: tenantId,
          family_id: familyId,
          token_hash: tokenHash,
          expires_at: expiresAt,
          revoked_at: null,
        })
        .execute();
    });

    return { rawToken, familyId, expiresAt };
  }

  /**
   * Rotates a refresh token. If an already-revoked token is presented (reuse),
   * the entire token family is immediately revoked.
   */
  async rotate(tenantId: string, rawToken: string): Promise<RotatedRefreshToken | null> {
    const tokenHash = hashToken(rawToken);

    return withTenantContext(this.db, tenantId, async (trx) => {
      const existing = await trx
        .selectFrom('refresh_tokens')
        .selectAll()
        .where('token_hash', '=', tokenHash)
        .executeTakeFirst();

      if (!existing) return null;

      if (existing.revoked_at !== null || existing.expires_at < new Date()) {
        // Token reuse or expired token: revoke entire family
        await trx
          .updateTable('refresh_tokens')
          .set({ revoked_at: new Date() })
          .where('family_id', '=', existing.family_id)
          .where('revoked_at', 'is', null)
          .execute();
        return null;
      }

      // Revoke current token and issue successor in the same family
      await trx
        .updateTable('refresh_tokens')
        .set({ revoked_at: new Date() })
        .where('id', '=', existing.id)
        .execute();

      const nextRaw = randomBytes(32).toString('hex');
      const nextExpiresAt = new Date(Date.now() + this.ttlDays * 24 * 60 * 60 * 1000);

      await trx
        .insertInto('refresh_tokens')
        .values({
          identity_id: existing.identity_id,
          tenant_id: tenantId,
          family_id: existing.family_id,
          token_hash: hashToken(nextRaw),
          expires_at: nextExpiresAt,
          revoked_at: null,
        })
        .execute();

      return {
        rawToken: nextRaw,
        familyId: existing.family_id,
        expiresAt: nextExpiresAt,
        identityId: existing.identity_id,
        tenantId: existing.tenant_id,
      };
    });
  }

  async revokeFamily(tenantId: string, familyId: string): Promise<void> {
    await withTenantContext(this.db, tenantId, async (trx) => {
      await trx
        .updateTable('refresh_tokens')
        .set({ revoked_at: new Date() })
        .where('family_id', '=', familyId)
        .where('revoked_at', 'is', null)
        .execute();
    });
  }
}
