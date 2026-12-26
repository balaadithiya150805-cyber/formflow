import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { REGISTERED_X_KEYWORDS } from '@formflow/form-package-spec';
import { quoteIdent, type FormIR } from '@formflow/schema-compiler';
import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import { maskPayload, maskTypedRow } from './masking';

export const RUNTIME_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
} as const;

@Injectable()
export class RuntimeFormsService {
  private readonly ajv: Ajv;
  private readonly validatorCache = new Map<string, ValidateFunction>();

  constructor(@Inject(RUNTIME_TOKENS.APP_DB) private readonly appDb: Kysely<Database>) {
    this.ajv = new Ajv({
      allErrors: true,
      strict: true,
      coerceTypes: false,
    });
    addFormats(this.ajv);
    for (const kw of REGISTERED_X_KEYWORDS) {
      this.ajv.addKeyword(kw);
    }
  }

  private getValidator(formVersionId: string, formSchema: Record<string, unknown>): ValidateFunction {
    let validate = this.validatorCache.get(formVersionId);
    if (!validate) {
      validate = this.ajv.compile(formSchema);
      this.validatorCache.set(formVersionId, validate);
    }
    return validate;
  }

  private validatePayloadOrThrow(
    formVersionId: string,
    formSchema: Record<string, unknown>,
    payload: unknown,
  ): Record<string, unknown> {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new BadRequestException({
        code: 'E_SUBMISSION_INVALID',
        message: 'Submission payload must be a JSON object',
        details: [{ path: '/', message: 'Expected object' }],
      });
    }

    const validate = this.getValidator(formVersionId, formSchema);
    const valid = validate(payload);
    if (!valid) {
      const details = (validate.errors ?? []).map((err) => ({
        path: err.instancePath || '/',
        message: err.message ?? 'Validation error',
      }));
      throw new BadRequestException({
        code: 'E_SUBMISSION_INVALID',
        message: 'Submission failed schema validation',
        details,
      });
    }
    return payload as Record<string, unknown>;
  }

  /**
   * Explicitly verifies submitted x-relation UUIDs inside the caller's tenant
   * context because PostgreSQL FK constraints bypass RLS.
   */
  private async verifyRelationsInTx(
    trx: Transaction<Database>,
    ir: FormIR,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const checks: Array<{ table: string; column: string; value: unknown; path: string }> = [];

    for (const field of ir.fields) {
      if (field.relation && payload[field.key] !== undefined && payload[field.key] !== null) {
        checks.push({
          table: field.relation.table,
          column: field.relation.column,
          value: payload[field.key],
          path: `/properties/${field.key}`,
        });
      }
    }

    for (const group of ir.childGroups) {
      const items = payload[group.key];
      if (!Array.isArray(items)) continue;
      for (let i = 0; i < items.length; i++) {
        const item = items[i] as Record<string, unknown>;
        for (const cf of group.fields) {
          if (cf.relation && item?.[cf.key] !== undefined && item[cf.key] !== null) {
            checks.push({
              table: cf.relation.table,
              column: cf.relation.column,
              value: item[cf.key],
              path: `/properties/${group.key}/${i}/${cf.key}`,
            });
          }
        }
      }
    }

    for (const chk of checks) {
      if (chk.table === 'departments' && chk.column === 'id') {
        const found = await trx
          .selectFrom('departments')
          .select('id')
          .where('id', '=', String(chk.value))
          .executeTakeFirst();
        if (!found) {
          throw new BadRequestException({
            code: 'E_RELATION_NOT_FOUND',
            message: 'Referenced department not found in tenant',
            details: [{ path: chk.path, message: 'Invalid department reference' }],
          });
        }
      } else if (chk.table === 'designations' && chk.column === 'id') {
        const found = await trx
          .selectFrom('designations')
          .select('id')
          .where('id', '=', String(chk.value))
          .executeTakeFirst();
        if (!found) {
          throw new BadRequestException({
            code: 'E_RELATION_NOT_FOUND',
            message: 'Referenced designation not found in tenant',
            details: [{ path: chk.path, message: 'Invalid designation reference' }],
          });
        }
      }
    }
  }

  private async insertChildRowsInTx(
    trx: Transaction<Database>,
    tenantId: string,
    parentId: string,
    ir: FormIR,
    payload: Record<string, unknown>,
  ): Promise<void> {
    for (const group of ir.childGroups) {
      const items = payload[group.key];
      if (!Array.isArray(items) || items.length === 0) continue;

      const colNames = [
        quoteIdent('tenant_id'),
        quoteIdent('parent_id'),
        ...group.fields.map((f) => quoteIdent(f.column)),
      ];
      const fqChild = sql.raw(`"forms".${quoteIdent(group.tableName)}`);
      const colsSql = sql.raw(colNames.join(', '));

      for (const rawItem of items) {
        const item = rawItem as Record<string, unknown>;
        const vals = [
          sql`${tenantId}::uuid`,
          sql`${parentId}::uuid`,
          ...group.fields.map((f) => sql`${item[f.key] ?? null}`),
        ];
        await sql`INSERT INTO ${fqChild} (${colsSql}) VALUES (${sql.join(vals)})`.execute(trx);
      }
    }
  }

  async listPublishedForms(tenantId: string) {
    return withTenantContext(this.appDb, tenantId, (trx) =>
      trx
        .selectFrom('form_definitions')
        .select(['id', 'code', 'name', 'latest_version', 'latest_generation', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .where('status', '=', 'active')
        .orderBy('created_at', 'desc')
        .execute(),
    );
  }

  async getPublishedForm(tenantId: string, formCode: string) {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const def = await trx
        .selectFrom('form_definitions')
        .select(['id', 'code', 'name', 'latest_version'])
        .where('tenant_id', '=', tenantId)
        .where('code', '=', formCode)
        .where('status', '=', 'active')
        .executeTakeFirst();

      if (!def) return null;

      const ver = await trx
        .selectFrom('form_versions')
        .select(['id', 'version', 'generation', 'form_schema', 'ui_schema'])
        .where('tenant_id', '=', tenantId)
        .where('form_definition_id', '=', def.id)
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirst();

      if (!ver) return null;

      const labelsRow = await trx
        .selectFrom('label_bundles')
        .select(['labels_json'])
        .where('tenant_id', '=', tenantId)
        .where('form_version_id', '=', ver.id)
        .where('lang', '=', 'en')
        .orderBy('bundle_version', 'desc')
        .limit(1)
        .executeTakeFirst();

      return {
        formDefinitionId: def.id,
        formVersionId: ver.id,
        code: def.code,
        name: def.name,
        version: ver.version,
        generation: ver.generation,
        formSchema: ver.form_schema,
        uiSchema: ver.ui_schema,
        labels: { en: labelsRow?.labels_json ?? {} },
      };
    });
  }

  async submit(actor: AccessTokenClaims, formCode: string, rawPayload: unknown) {
    const tenantId = actor.tenantId;

    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const def = await trx
        .selectFrom('form_definitions')
        .select(['id', 'code'])
        .where('tenant_id', '=', tenantId)
        .where('code', '=', formCode)
        .where('status', '=', 'active')
        .executeTakeFirst();

      if (!def) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
      }

      const ver = await trx
        .selectFrom('form_versions')
        .select(['id', 'form_schema', 'ir_json'])
        .where('tenant_id', '=', tenantId)
        .where('form_definition_id', '=', def.id)
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirstOrThrow();

      const ir = ver.ir_json as unknown as FormIR;
      const payload = this.validatePayloadOrThrow(ver.id, ver.form_schema, rawPayload);
      await this.verifyRelationsInTx(trx, ir, payload);

      const wf = await trx
        .selectFrom('workflow_versions')
        .select(['id'])
        .where('tenant_id', '=', tenantId)
        .where('form_version_id', '=', ver.id)
        .executeTakeFirst();

      const year = new Date().getUTCFullYear();
      const seqRes = await sql<{ last_seq: number }>`
        INSERT INTO ref_counters (tenant_id, form_code, year, last_seq)
        VALUES (${tenantId}::uuid, ${formCode}, ${year}, 1)
        ON CONFLICT (tenant_id, form_code, year)
        DO UPDATE SET last_seq = ref_counters.last_seq + 1
        RETURNING last_seq
      `.execute(trx);
      const seq = seqRes.rows[0]!.last_seq;
      const referenceNo = `FF-${formCode.toUpperCase()}-${year}-${String(seq).padStart(6, '0')}`;

      const initialStatus = wf ? 'IN_REVIEW' : 'SUBMITTED';
      const initialLevel = wf ? 1 : null;

      const insertedSub = await trx
        .insertInto('submissions')
        .values({
          tenant_id: tenantId,
          form_definition_id: def.id,
          form_version_id: ver.id,
          workflow_version_id: wf?.id ?? null,
          reference_no: referenceNo,
          applicant_id: actor.sub,
          department_id: null,
          status: initialStatus,
          current_level: initialLevel,
          return_level: null,
          current_revision_no: 1,
          payload_jsonb: payload,
          data_snapshots: {},
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      await trx
        .insertInto('submission_revisions')
        .values({
          tenant_id: tenantId,
          submission_id: insertedSub.id,
          revision_no: 1,
          form_version_id: ver.id,
          payload_jsonb: payload,
          submitted_by: actor.sub,
        })
        .execute();

      // Write typed parent row into forms.<ir.physicalTable>
      const fqMain = sql.raw(`"forms".${quoteIdent(ir.physicalTable)}`);
      const parentCols = [
        quoteIdent('tenant_id'),
        quoteIdent('submission_id'),
        quoteIdent('revision_no'),
        ...ir.fields.map((f) => quoteIdent(f.column)),
      ];
      const parentVals = [
        sql`${tenantId}::uuid`,
        sql`${insertedSub.id}::uuid`,
        sql`1`,
        ...ir.fields.map((f) => sql`${payload[f.key] ?? null}`),
      ];
      const parentInsertRes = await sql<{ id: string }>`
        INSERT INTO ${fqMain} (${sql.raw(parentCols.join(', '))})
        VALUES (${sql.join(parentVals)})
        RETURNING id
      `.execute(trx);
      const typedParentId = parentInsertRes.rows[0]!.id;

      await this.insertChildRowsInTx(trx, tenantId, typedParentId, ir, payload);

      const safeMetadata = {
        referenceNo,
        formCode,
        formVersionId: ver.id,
        revisionNo: 1,
        fieldKeys: Object.keys(payload),
      };

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'submission.created',
        entityType: 'submission',
        entityId: insertedSub.id,
        payload: safeMetadata,
      });

      await trx
        .insertInto('outbox')
        .values({
          tenant_id: tenantId,
          type: 'submission.created',
          payload: { submissionId: insertedSub.id, ...safeMetadata },
        })
        .execute();

      return {
        id: insertedSub.id,
        referenceNo,
        formCode,
        formVersionId: ver.id,
        status: initialStatus,
        currentLevel: initialLevel,
        revisionNo: 1,
      };
    });
  }

  async resubmit(
    actor: AccessTokenClaims,
    formCode: string,
    submissionId: string,
    rawPayload: unknown,
  ) {
    const tenantId = actor.tenantId;

    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const locked = await sql<{
        id: string;
        form_definition_id: string;
        form_version_id: string;
        applicant_id: string;
        status: string;
        return_level: number | null;
        current_revision_no: number;
        reference_no: string;
        code: string;
      }>`
        SELECT s.id, s.form_definition_id, s.form_version_id, s.applicant_id,
               s.status, s.return_level, s.current_revision_no, s.reference_no, fd.code
        FROM submissions s
        JOIN form_definitions fd ON fd.id = s.form_definition_id
        WHERE s.id = ${submissionId}::uuid
          AND s.tenant_id = ${tenantId}::uuid
          AND fd.code = ${formCode}
        FOR UPDATE OF s
      `.execute(trx);

      const sub = locked.rows[0];
      if (!sub || sub.applicant_id !== actor.sub) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Submission not found' });
      }

      if (sub.status !== 'RETURNED') {
        throw new ConflictException({
          code: 'E_NOT_RETURNED',
          message: 'Submission can only be resubmitted when status is RETURNED',
        });
      }

      // Re-validate strictly against the submission's originally bound form_version_id
      const ver = await trx
        .selectFrom('form_versions')
        .select(['id', 'form_schema', 'ir_json'])
        .where('tenant_id', '=', tenantId)
        .where('id', '=', sub.form_version_id)
        .executeTakeFirstOrThrow();

      const ir = ver.ir_json as unknown as FormIR;
      const payload = this.validatePayloadOrThrow(ver.id, ver.form_schema, rawPayload);
      await this.verifyRelationsInTx(trx, ir, payload);

      const nextRev = sub.current_revision_no + 1;
      const resumeLevel = sub.return_level ?? 1;

      await trx
        .insertInto('submission_revisions')
        .values({
          tenant_id: tenantId,
          submission_id: sub.id,
          revision_no: nextRev,
          form_version_id: ver.id,
          payload_jsonb: payload,
          submitted_by: actor.sub,
        })
        .execute();

      await trx
        .updateTable('submissions')
        .set({
          status: 'IN_REVIEW',
          current_level: resumeLevel,
          return_level: null,
          current_revision_no: nextRev,
          payload_jsonb: payload,
          updated_at: new Date(),
        })
        .where('id', '=', sub.id)
        .where('tenant_id', '=', tenantId)
        .execute();

      // Sync typed parent row + replace child rows in original physical table
      const fqMain = sql.raw(`"forms".${quoteIdent(ir.physicalTable)}`);
      const setAssignments = [
        sql`${sql.raw(quoteIdent('revision_no'))} = ${nextRev}`,
        ...ir.fields.map(
          (f) => sql`${sql.raw(quoteIdent(f.column))} = ${payload[f.key] ?? null}`,
        ),
      ];
      const updatedParent = await sql<{ id: string }>`
        UPDATE ${fqMain}
        SET ${sql.join(setAssignments)}
        WHERE tenant_id = ${tenantId}::uuid AND submission_id = ${sub.id}::uuid
        RETURNING id
      `.execute(trx);
      const typedParentId = updatedParent.rows[0]!.id;

      for (const group of ir.childGroups) {
        const fqChild = sql.raw(`"forms".${quoteIdent(group.tableName)}`);
        await sql`
          DELETE FROM ${fqChild}
          WHERE tenant_id = ${tenantId}::uuid AND parent_id = ${typedParentId}::uuid
        `.execute(trx);
      }
      await this.insertChildRowsInTx(trx, tenantId, typedParentId, ir, payload);

      const safeMetadata = {
        referenceNo: sub.reference_no,
        formCode,
        formVersionId: ver.id,
        revisionNo: nextRev,
        resumedLevel: resumeLevel,
        fieldKeys: Object.keys(payload),
      };

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'submission.resubmitted',
        entityType: 'submission',
        entityId: sub.id,
        payload: safeMetadata,
      });

      await trx
        .insertInto('outbox')
        .values({
          tenant_id: tenantId,
          type: 'submission.resubmitted',
          payload: { submissionId: sub.id, ...safeMetadata },
        })
        .execute();

      return {
        id: sub.id,
        referenceNo: sub.reference_no,
        status: 'IN_REVIEW',
        currentLevel: resumeLevel,
        revisionNo: nextRev,
      };
    });
  }

  async listSubmissions(actor: AccessTokenClaims, limit = 50) {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    return withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      let q = trx
        .selectFrom('submissions as s')
        .innerJoin('form_versions as fv', 'fv.id', 's.form_version_id')
        .select([
          's.id',
          's.reference_no',
          's.form_definition_id',
          's.form_version_id',
          's.applicant_id',
          's.status',
          's.current_level',
          's.current_revision_no',
          's.payload_jsonb',
          's.created_at',
          'fv.ir_json',
        ])
        .where('s.tenant_id', '=', actor.tenantId);

      if (actor.role === 'applicant') {
        q = q.where('s.applicant_id', '=', actor.sub);
      }

      const rows = await q.orderBy('s.created_at', 'desc').limit(safeLimit).execute();
      return rows.map((r) => ({
        id: r.id,
        referenceNo: r.reference_no,
        formDefinitionId: r.form_definition_id,
        formVersionId: r.form_version_id,
        applicantId: r.applicant_id,
        status: r.status,
        currentLevel: r.current_level,
        revisionNo: r.current_revision_no,
        payload: maskPayload(r.payload_jsonb, r.ir_json as unknown as FormIR),
        createdAt: r.created_at,
      }));
    });
  }

  async getSubmissionById(actor: AccessTokenClaims, submissionId: string) {
    return withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const row = await trx
        .selectFrom('submissions as s')
        .innerJoin('form_versions as fv', 'fv.id', 's.form_version_id')
        .select([
          's.id',
          's.reference_no',
          's.form_definition_id',
          's.form_version_id',
          's.applicant_id',
          's.status',
          's.current_level',
          's.return_level',
          's.current_revision_no',
          's.payload_jsonb',
          's.created_at',
          'fv.ir_json',
        ])
        .where('s.id', '=', submissionId)
        .where('s.tenant_id', '=', actor.tenantId)
        .executeTakeFirst();

      if (!row) return null;
      if (actor.role === 'applicant' && row.applicant_id !== actor.sub) {
        return null;
      }

      return {
        id: row.id,
        referenceNo: row.reference_no,
        formDefinitionId: row.form_definition_id,
        formVersionId: row.form_version_id,
        applicantId: row.applicant_id,
        status: row.status,
        currentLevel: row.current_level,
        returnLevel: row.return_level,
        revisionNo: row.current_revision_no,
        payload: maskPayload(row.payload_jsonb, row.ir_json as unknown as FormIR),
        createdAt: row.created_at,
      };
    });
  }

  async listFormRecords(
    tenantId: string,
    formCode: string,
    filters: Record<string, string>,
    sortField?: string,
    limit = 50,
  ) {
    const safeLimit = Math.min(Math.max(limit, 1), 200);

    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const def = await trx
        .selectFrom('form_definitions')
        .select(['id'])
        .where('tenant_id', '=', tenantId)
        .where('code', '=', formCode)
        .executeTakeFirst();

      if (!def) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
      }

      const ver = await trx
        .selectFrom('form_versions')
        .select(['ir_json'])
        .where('tenant_id', '=', tenantId)
        .where('form_definition_id', '=', def.id)
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirstOrThrow();

      const ir = ver.ir_json as unknown as FormIR;
      const fieldMap = new Map(ir.fields.map((f) => [f.key, f]));

      if (sortField !== undefined) {
        const sf = fieldMap.get(sortField);
        if (!sf || sf.mask) {
          throw new BadRequestException({
            code: 'E_FILTER_FORBIDDEN',
            message: `Sorting on '${sortField}' is not allowed`,
          });
        }
      }

      const whereParts = [sql`tenant_id = ${tenantId}::uuid`];
      for (const [k, v] of Object.entries(filters)) {
        const f = fieldMap.get(k);
        if (!f || f.mask) {
          throw new BadRequestException({
            code: 'E_FILTER_FORBIDDEN',
            message: `Filtering on '${k}' is not allowed`,
          });
        }
        whereParts.push(sql`${sql.raw(quoteIdent(f.column))}::text = ${v}`);
      }

      const fqMain = sql.raw(`"forms".${quoteIdent(ir.physicalTable)}`);
      const orderCol = sortField ? quoteIdent(fieldMap.get(sortField)!.column) : quoteIdent('created_at');
      const res = await sql<Record<string, unknown>>`
        SELECT * FROM ${fqMain}
        WHERE ${sql.join(whereParts, sql` AND `)}
        ORDER BY ${sql.raw(orderCol)} DESC
        LIMIT ${safeLimit}
      `.execute(trx);

      return res.rows.map((r) => maskTypedRow(r, ir));
    });
  }
}
