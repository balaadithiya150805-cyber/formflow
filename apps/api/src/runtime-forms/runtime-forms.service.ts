import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  extractRequiredLabelKeys,
  REGISTERED_X_KEYWORDS,
  SUPPORTED_LANGUAGES,
  validateLabelCoverage,
  type SupportedLanguage,
  type WorkflowDefinition,
} from '@formflow/form-package-spec';
import { quoteIdent, type FormIR } from '@formflow/schema-compiler';
import { transitionSubmission, type WorkflowStatus } from '@formflow/workflow-engine';
import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import { checkMonthlySubmissionQuotaInTx } from '../billing/quota.helper';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { AttachmentsService } from '../attachments/attachments.service';
import { DatasourcesService } from '../datasources/datasources.service';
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

  constructor(
    @Inject(RUNTIME_TOKENS.APP_DB) private readonly appDb: Kysely<Database>,
    @Optional() private readonly attachmentsService?: AttachmentsService,
    @Optional() private readonly datasourcesService?: DatasourcesService,
  ) {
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

  private stripClientSnapshots(raw: unknown): unknown {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return raw;
    }
    const copy = { ...(raw as Record<string, unknown>) };
    delete copy._snapshots;
    return copy;
  }

  private extractAttachmentRefs(ir: FormIR, payload: Record<string, unknown>) {
    const refs: Array<{ fieldKey: string; attachmentId: string }> = [];
    for (const f of ir.fields) {
      if (f.file && typeof payload[f.key] === 'string' && payload[f.key]) {
        refs.push({ fieldKey: f.key, attachmentId: String(payload[f.key]) });
      }
    }
    return refs;
  }

  private async resolveDatasourceSnapshots(
    tenantId: string,
    ir: FormIR,
    payload: Record<string, unknown>,
  ): Promise<Record<string, { value: string; label: string; capturedAt: string }>> {
    const snapshots: Record<string, { value: string; label: string; capturedAt: string }> = {};
    if (!this.datasourcesService) return snapshots;

    const capturedAt = new Date().toISOString();
    for (const f of ir.fields) {
      if (!f.datasource) continue;
      const val = payload[f.key];
      if (val === undefined || val === null || val === '') continue;
      const strVal = String(val);
      const { options } = await this.datasourcesService.getOptions(
        tenantId,
        f.datasource.datasourceCode,
        {
          valueField: f.datasource.valueField,
          labelField: f.datasource.labelField,
        },
      );
      const match = options.find((o) => o.value === strVal);
      if (!match) {
        throw new BadRequestException({
          code: 'E_DATASOURCE_VALUE_INVALID',
          message: `Value '${strVal}' is not a valid option for '${f.datasource.datasourceCode}'`,
          details: [{ path: `/${f.key}`, message: 'Invalid datasource option' }],
        });
      }
      snapshots[f.key] = { value: match.value, label: match.label, capturedAt };
    }
    return snapshots;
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

  private async loadLabelsForVersion(
    trx: Transaction<Database>,
    tenantId: string,
    formVersionId: string,
    lang: SupportedLanguage = 'en',
  ): Promise<{ en: Record<string, string>; active: Record<string, string> }> {
    const enRow = await trx
      .selectFrom('label_bundles')
      .select(['labels_json'])
      .where('tenant_id', '=', tenantId)
      .where('form_version_id', '=', formVersionId)
      .where('lang', '=', 'en')
      .orderBy('bundle_version', 'desc')
      .limit(1)
      .executeTakeFirst();

    const enLabels = enRow?.labels_json ?? {};
    if (lang === 'en') {
      return { en: enLabels, active: enLabels };
    }

    const langRow = await trx
      .selectFrom('label_bundles')
      .select(['labels_json'])
      .where('tenant_id', '=', tenantId)
      .where('form_version_id', '=', formVersionId)
      .where('lang', '=', lang)
      .orderBy('bundle_version', 'desc')
      .limit(1)
      .executeTakeFirst();

    return {
      en: enLabels,
      active: { ...enLabels, ...(langRow?.labels_json ?? {}) },
    };
  }

  async getPublishedForm(tenantId: string, formCode: string, lang: SupportedLanguage = 'en') {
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

      const labels = await this.loadLabelsForVersion(trx, tenantId, ver.id, lang);

      return {
        formDefinitionId: def.id,
        formVersionId: ver.id,
        code: def.code,
        name: labels.active['form.title'] ?? def.name,
        version: ver.version,
        generation: ver.generation,
        lang,
        formSchema: ver.form_schema,
        uiSchema: ver.ui_schema,
        labels: {
          en: labels.en,
          [lang]: labels.active,
        },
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

      // Subscription plan monthly submission quota check
      await checkMonthlySubmissionQuotaInTx(trx, tenantId);

      const ver = await trx
        .selectFrom('form_versions')
        .select(['id', 'form_schema', 'ir_json'])
        .where('tenant_id', '=', tenantId)
        .where('form_definition_id', '=', def.id)
        .orderBy('version', 'desc')
        .limit(1)
        .executeTakeFirstOrThrow();

      const ir = ver.ir_json as unknown as FormIR;
      const payload = this.validatePayloadOrThrow(
        ver.id,
        ver.form_schema,
        this.stripClientSnapshots(rawPayload),
      );
      await this.verifyRelationsInTx(trx, ir, payload);
      const snapshots = await this.resolveDatasourceSnapshots(tenantId, ir, payload);
      const storedPayload =
        Object.keys(snapshots).length > 0 ? { ...payload, _snapshots: snapshots } : payload;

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
          payload_jsonb: storedPayload,
          data_snapshots: snapshots,
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      const attachmentRefs = this.extractAttachmentRefs(ir, payload);
      if (attachmentRefs.length > 0 && this.attachmentsService) {
        await this.attachmentsService.bindAttachmentsInTx(trx, {
          tenantId,
          actorId: actor.sub,
          formCode,
          submissionId: insertedSub.id,
          attachmentRefs,
        });
      }

      await trx
        .insertInto('submission_revisions')
        .values({
          tenant_id: tenantId,
          submission_id: insertedSub.id,
          revision_no: 1,
          form_version_id: ver.id,
          payload_jsonb: storedPayload,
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
        workflow_version_id: string | null;
        applicant_id: string;
        department_id: string | null;
        status: WorkflowStatus;
        current_level: number | null;
        return_level: number | null;
        current_revision_no: number;
        reference_no: string;
        code: string;
      }>`
        SELECT s.id, s.form_definition_id, s.form_version_id, s.workflow_version_id,
               s.applicant_id, s.department_id, s.status, s.current_level,
               s.return_level, s.current_revision_no, s.reference_no, fd.code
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

      let resumeLevel = sub.return_level ?? 1;
      if (sub.workflow_version_id) {
        const wv = await trx
          .selectFrom('workflow_versions')
          .select(['definition_json'])
          .where('id', '=', sub.workflow_version_id)
          .where('tenant_id', '=', tenantId)
          .executeTakeFirstOrThrow();

        const wfRes = transitionSubmission(
          wv.definition_json as unknown as WorkflowDefinition,
          {
            status: sub.status,
            currentLevel: sub.current_level,
            returnLevel: sub.return_level,
            applicantId: sub.applicant_id,
            departmentId: sub.department_id,
          },
          {
            id: actor.sub,
            role: actor.role,
            designationCodes: [],
            departmentId: null,
          },
          { type: 'RESUBMIT' },
        );
        if (!wfRes.ok) {
          throw new ConflictException({ code: wfRes.code, message: wfRes.message });
        }
        resumeLevel = wfRes.nextState.currentLevel ?? resumeLevel;
      }

      // Re-validate strictly against the submission's originally bound form_version_id
      const ver = await trx
        .selectFrom('form_versions')
        .select(['id', 'form_schema', 'ir_json'])
        .where('tenant_id', '=', tenantId)
        .where('id', '=', sub.form_version_id)
        .executeTakeFirstOrThrow();

      const ir = ver.ir_json as unknown as FormIR;
      const payload = this.validatePayloadOrThrow(
        ver.id,
        ver.form_schema,
        this.stripClientSnapshots(rawPayload),
      );
      await this.verifyRelationsInTx(trx, ir, payload);
      const snapshots = await this.resolveDatasourceSnapshots(tenantId, ir, payload);
      const storedPayload =
        Object.keys(snapshots).length > 0 ? { ...payload, _snapshots: snapshots } : payload;

      const attachmentRefs = this.extractAttachmentRefs(ir, payload);
      if (attachmentRefs.length > 0 && this.attachmentsService) {
        await this.attachmentsService.bindAttachmentsInTx(trx, {
          tenantId,
          actorId: actor.sub,
          formCode,
          submissionId: sub.id,
          attachmentRefs,
          isResubmit: true,
        });
      }

      const nextRev = sub.current_revision_no + 1;

      await trx
        .insertInto('submission_revisions')
        .values({
          tenant_id: tenantId,
          submission_id: sub.id,
          revision_no: nextRev,
          form_version_id: ver.id,
          payload_jsonb: storedPayload,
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
          payload_jsonb: storedPayload,
          data_snapshots: snapshots,
          updated_at: new Date(),
        })
        .where('id', '=', sub.id)
        .where('tenant_id', '=', tenantId)
        .execute();

      await trx
        .insertInto('workflow_actions')
        .values({
          tenant_id: tenantId,
          submission_id: sub.id,
          level: resumeLevel,
          action: 'RESUBMIT',
          actor_id: actor.sub,
          remarks: null,
          from_status: sub.status,
          to_status: 'IN_REVIEW',
        })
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

  async getSubmissionById(
    actor: AccessTokenClaims,
    submissionId: string,
    lang: SupportedLanguage = 'en',
  ) {
    return withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const row = await trx
        .selectFrom('submissions as s')
        .innerJoin('form_definitions as fd', 'fd.id', 's.form_definition_id')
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
          'fd.code as form_code',
          'fd.name as form_name',
          'fv.form_schema',
          'fv.ui_schema',
          'fv.ir_json',
        ])
        .where('s.id', '=', submissionId)
        .where('s.tenant_id', '=', actor.tenantId)
        .executeTakeFirst();

      if (!row) return null;
      if (actor.role === 'applicant' && row.applicant_id !== actor.sub) {
        return null;
      }

      const actions = await trx
        .selectFrom('workflow_actions as wa')
        .leftJoin('identities as i', 'i.id', 'wa.actor_id')
        .select([
          'wa.id',
          'wa.level',
          'wa.action',
          'wa.remarks',
          'wa.from_status',
          'wa.to_status',
          'wa.created_at',
          'i.display_name as actor_name',
        ])
        .where('wa.tenant_id', '=', actor.tenantId)
        .where('wa.submission_id', '=', row.id)
        .orderBy('wa.created_at', 'asc')
        .execute();

      const ir = row.ir_json as unknown as FormIR;
      const versionLabels = await this.loadLabelsForVersion(
        trx,
        actor.tenantId,
        row.form_version_id,
        lang,
      );
      return {
        id: row.id,
        referenceNo: row.reference_no,
        formCode: row.form_code,
        formName: versionLabels.active['form.title'] ?? row.form_name,
        formDefinitionId: row.form_definition_id,
        formVersionId: row.form_version_id,
        applicantId: row.applicant_id,
        status: row.status,
        currentLevel: row.current_level,
        returnLevel: row.return_level,
        revisionNo: row.current_revision_no,
        payload: maskPayload(row.payload_jsonb, ir),
        formSchema: row.form_schema,
        uiSchema: row.ui_schema,
        labels: {
          ...ir.labels,
          en: versionLabels.en,
          [lang]: versionLabels.active,
        },
        maskedFields: ir.fields.filter((f) => Boolean(f.mask)).map((f) => f.key),
        actions: actions.map((a) => ({
          id: a.id,
          level: a.level,
          action: a.action,
          remarks: a.remarks,
          fromStatus: a.from_status,
          toStatus: a.to_status,
          actorName: a.actor_name ?? 'User',
          createdAt: a.created_at,
        })),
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

  async getVersionLabels(tenantId: string, formCode: string, version: number) {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const ver = await trx
        .selectFrom('form_definitions as fd')
        .innerJoin('form_versions as fv', 'fv.form_definition_id', 'fd.id')
        .select(['fv.id as form_version_id'])
        .where('fd.tenant_id', '=', tenantId)
        .where('fd.code', '=', formCode)
        .where('fv.version', '=', version)
        .executeTakeFirst();

      if (!ver) return null;

      const rows = await trx
        .selectFrom('label_bundles')
        .select(['lang', 'bundle_version', 'labels_json', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .where('form_version_id', '=', ver.form_version_id)
        .orderBy('bundle_version', 'desc')
        .execute();

      const bundles: Record<string, { bundleVersion: number; labels: Record<string, string> }> = {};
      for (const r of rows) {
        if (!bundles[r.lang]) {
          bundles[r.lang] = { bundleVersion: r.bundle_version, labels: r.labels_json };
        }
      }

      return { formCode, version, formVersionId: ver.form_version_id, bundles };
    });
  }

  async updateVersionLabels(
    actor: AccessTokenClaims,
    formCode: string,
    version: number,
    lang: string,
    labelsInput: Record<string, string>,
  ) {
    if (!(SUPPORTED_LANGUAGES as readonly string[]).includes(lang)) {
      throw new BadRequestException({
        code: 'E_UNSUPPORTED_LANGUAGE',
        message: `Unsupported language '${lang}'`,
      });
    }
    const typedLang = lang as SupportedLanguage;
    const tenantId = actor.tenantId;

    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const ver = await trx
        .selectFrom('form_definitions as fd')
        .innerJoin('form_versions as fv', 'fv.form_definition_id', 'fd.id')
        .select(['fv.id as form_version_id', 'fv.form_schema', 'fv.ui_schema'])
        .where('fd.tenant_id', '=', tenantId)
        .where('fd.code', '=', formCode)
        .where('fv.version', '=', version)
        .executeTakeFirst();

      if (!ver) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form version not found' });
      }

      const requiredKeys = extractRequiredLabelKeys(ver.form_schema, ver.ui_schema);
      const coverageErrors = validateLabelCoverage({
        languages: [typedLang],
        requiredKeys,
        labels: { [typedLang]: labelsInput },
        allowAutoEnglish: false,
      });

      if (coverageErrors.length > 0) {
        throw new BadRequestException({
          code: coverageErrors[0]!.code,
          message: coverageErrors[0]!.message,
          details: coverageErrors,
        });
      }

      await sql`
        SELECT pg_advisory_xact_lock(hashtext(${`${tenantId}:${ver.form_version_id}:${typedLang}`}))
      `.execute(trx);

      const latest = await trx
        .selectFrom('label_bundles')
        .select(['bundle_version'])
        .where('tenant_id', '=', tenantId)
        .where('form_version_id', '=', ver.form_version_id)
        .where('lang', '=', typedLang)
        .orderBy('bundle_version', 'desc')
        .limit(1)
        .executeTakeFirst();

      const nextBundleVersion = latest ? latest.bundle_version + 1 : 1;

      await trx
        .insertInto('label_bundles')
        .values({
          tenant_id: tenantId,
          form_version_id: ver.form_version_id,
          lang: typedLang,
          bundle_version: nextBundleVersion,
          labels_json: labelsInput,
        })
        .execute();

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'labels.updated',
        entityType: 'label_bundle',
        entityId: ver.form_version_id,
        payload: { formCode, version, lang: typedLang, bundleVersion: nextBundleVersion },
      });

      return {
        formCode,
        version,
        formVersionId: ver.form_version_id,
        lang: typedLang,
        bundleVersion: nextBundleVersion,
      };
    });
  }
}
