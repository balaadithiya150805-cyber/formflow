import { Inject, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import { computeAuditHash } from './audit-writer';

export const AUDIT_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
} as const;

export interface AuditVerifyResult {
  valid: boolean;
  count: number;
  brokenAtSeq?: number;
  reason?: string;
}

@Injectable()
export class AuditService {
  constructor(@Inject(AUDIT_TOKENS.APP_DB) private readonly appDb: Kysely<Database>) {}

  async verifyChain(tenantId: string): Promise<AuditVerifyResult> {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const rows = await trx
        .selectFrom('audit_logs')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .orderBy('seq_num', 'asc')
        .execute();

      let expectedPrev = '0'.repeat(64);
      let expectedSeq = 1;

      for (const row of rows) {
        const seqNum = Number(row.seq_num);
        if (seqNum !== expectedSeq) {
          return {
            valid: false,
            count: rows.length,
            brokenAtSeq: expectedSeq,
            reason: `Sequence gap: expected ${expectedSeq}, found ${seqNum}`,
          };
        }
        if (row.prev_hash !== expectedPrev) {
          return {
            valid: false,
            count: rows.length,
            brokenAtSeq: seqNum,
            reason: 'prev_hash mismatch',
          };
        }
        const computed = computeAuditHash({
          prevHash: row.prev_hash,
          seqNum,
          tenantId: row.tenant_id,
          actorId: row.actor_id,
          action: row.action,
          entityType: row.entity_type,
          entityId: row.entity_id,
          payload: row.payload_json,
          createdAtIso: new Date(row.created_at).toISOString(),
        });
        if (computed !== row.curr_hash) {
          return {
            valid: false,
            count: rows.length,
            brokenAtSeq: seqNum,
            reason: 'curr_hash mismatch (tampering detected)',
          };
        }
        expectedPrev = row.curr_hash;
        expectedSeq++;
      }

      return { valid: true, count: rows.length };
    });
  }

  async getChainHead(tenantId: string) {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const head = await trx
        .selectFrom('audit_logs')
        .select(['seq_num', 'curr_hash', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .orderBy('seq_num', 'desc')
        .limit(1)
        .executeTakeFirst();

      if (!head) return null;
      return {
        seqNum: Number(head.seq_num),
        currHash: head.curr_hash,
        createdAt: head.created_at,
      };
    });
  }
}
