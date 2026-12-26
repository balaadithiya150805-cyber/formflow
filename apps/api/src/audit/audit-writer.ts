import { createHash } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import type { Database } from '../db/types';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalJson).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return (
    '{' +
    keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',') +
    '}'
  );
}

export function computeAuditHash(params: {
  prevHash: string;
  seqNum: number;
  tenantId: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
  createdAtIso: string;
}): string {
  const input = [
    params.prevHash,
    String(params.seqNum),
    params.tenantId,
    params.actorId,
    params.action,
    params.entityType,
    params.entityId,
    canonicalJson(params.payload),
    params.createdAtIso,
  ].join('|');

  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Appends a hash-chained audit event inside the caller's transaction,
 * serialized per tenant via a transaction-scoped advisory lock.
 */
export async function appendAuditEventInTx(
  trx: Transaction<Database>,
  event: {
    tenantId: string;
    actorId: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    payload: Record<string, unknown>;
  },
): Promise<{ seqNum: number; currHash: string }> {
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`audit:${event.tenantId}`}))`.execute(trx);

  const last = await trx
    .selectFrom('audit_logs')
    .select(['seq_num', 'curr_hash'])
    .where('tenant_id', '=', event.tenantId)
    .orderBy('seq_num', 'desc')
    .limit(1)
    .executeTakeFirst();

  const seqNum = last ? Number(last.seq_num) + 1 : 1;
  const prevHash = last ? last.curr_hash : '0'.repeat(64);
  const now = new Date();
  const createdAtIso = now.toISOString();

  const currHash = computeAuditHash({
    prevHash,
    seqNum,
    tenantId: event.tenantId,
    actorId: event.actorId,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId,
    payload: event.payload,
    createdAtIso,
  });

  await trx
    .insertInto('audit_logs')
    .values({
      tenant_id: event.tenantId,
      seq_num: seqNum,
      actor_id: event.actorId,
      actor_role: event.actorRole,
      action: event.action,
      entity_type: event.entityType,
      entity_id: event.entityId,
      payload_json: event.payload,
      prev_hash: prevHash,
      curr_hash: currHash,
      created_at: now,
    })
    .execute();

  return { seqNum, currHash };
}
