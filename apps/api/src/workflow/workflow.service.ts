import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { WorkflowDefinition } from '@formflow/form-package-spec';
import type { FormIR } from '@formflow/schema-compiler';
import {
  transitionSubmission,
  type WorkflowActor,
  type WorkflowEvent,
  type WorkflowStatus,
} from '@formflow/workflow-engine';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import { maskPayload } from '../runtime-forms/masking';

export const WORKFLOW_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
} as const;

@Injectable()
export class WorkflowService {
  constructor(@Inject(WORKFLOW_TOKENS.APP_DB) private readonly appDb: Kysely<Database>) {}

  private async loadActorProfile(
    trx: Transaction<Database>,
    actor: AccessTokenClaims,
  ): Promise<WorkflowActor> {
    const rows = await trx
      .selectFrom('memberships as m')
      .leftJoin('designations as d', 'd.id', 'm.designation_id')
      .select(['m.role', 'm.department_id', 'd.code as designation_code'])
      .where('m.tenant_id', '=', actor.tenantId)
      .where('m.identity_id', '=', actor.sub)
      .where('m.status', '=', 'active')
      .where('m.role', 'in', ['officer', 'tenant_admin'])
      .execute();

    const designationCodes = rows
      .map((r) => r.designation_code)
      .filter((c): c is string => typeof c === 'string');

    return {
      id: actor.sub,
      role: actor.role,
      designationCodes,
      departmentId: rows[0]?.department_id ?? null,
    };
  }

  async getInbox(actor: AccessTokenClaims, limit = 50) {
    if (actor.role !== 'officer' && actor.role !== 'tenant_admin') {
      throw new ForbiddenException({
        code: 'E_FORBIDDEN',
        message: 'Only officers can access the task inbox',
      });
    }

    const safeLimit = Math.min(Math.max(limit, 1), 200);
    return withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const profile = await this.loadActorProfile(trx, actor);
      if (profile.designationCodes.length === 0) {
        return [];
      }

      const rows = await trx
        .selectFrom('submissions as s')
        .innerJoin('form_definitions as fd', 'fd.id', 's.form_definition_id')
        .innerJoin('form_versions as fv', 'fv.id', 's.form_version_id')
        .innerJoin('workflow_versions as wv', 'wv.id', 's.workflow_version_id')
        .select([
          's.id',
          's.reference_no',
          's.applicant_id',
          's.department_id',
          's.status',
          's.current_level',
          's.current_revision_no',
          's.payload_jsonb',
          's.created_at',
          'fd.code as form_code',
          'fd.name as form_name',
          'fv.ir_json',
          'wv.definition_json',
        ])
        .where('s.tenant_id', '=', actor.tenantId)
        .where('s.status', '=', 'IN_REVIEW')
        .where('s.applicant_id', '!=', actor.sub)
        .orderBy('s.created_at', 'asc')
        .limit(safeLimit)
        .execute();

      return rows
        .filter((r) => {
          const def = r.definition_json as unknown as WorkflowDefinition;
          const lvl = def.levels.find((l) => l.level === r.current_level);
          if (!lvl) return false;
          if (!profile.designationCodes.includes(lvl.designationCode)) return false;
          if (
            lvl.departmentScope === 'submission_department' &&
            r.department_id !== null &&
            profile.departmentId !== r.department_id
          ) {
            return false;
          }
          return true;
        })
        .map((r) => ({
          id: r.id,
          referenceNo: r.reference_no,
          formCode: r.form_code,
          formName: r.form_name,
          status: r.status,
          currentLevel: r.current_level,
          revisionNo: r.current_revision_no,
          payload: maskPayload(r.payload_jsonb, r.ir_json as unknown as FormIR),
          createdAt: r.created_at,
        }));
    });
  }

  async actOnSubmission(
    actor: AccessTokenClaims,
    submissionId: string,
    input: { action: 'APPROVE' | 'REJECT' | 'RETURN'; remarks?: string },
  ) {
    const tenantId = actor.tenantId;

    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const locked = await sql<{
        id: string;
        reference_no: string;
        applicant_id: string;
        department_id: string | null;
        status: WorkflowStatus;
        current_level: number | null;
        return_level: number | null;
        workflow_version_id: string | null;
      }>`
        SELECT id, reference_no, applicant_id, department_id, status,
               current_level, return_level, workflow_version_id
        FROM submissions
        WHERE id = ${submissionId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `.execute(trx);

      const sub = locked.rows[0];
      if (!sub) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Submission not found' });
      }
      if (!sub.workflow_version_id) {
        throw new ConflictException({
          code: 'E_NO_WORKFLOW',
          message: 'Submission has no workflow attached',
        });
      }

      const wv = await trx
        .selectFrom('workflow_versions')
        .select(['definition_json'])
        .where('id', '=', sub.workflow_version_id)
        .where('tenant_id', '=', tenantId)
        .executeTakeFirstOrThrow();

      const wfActor = await this.loadActorProfile(trx, actor);
      const definition = wv.definition_json as unknown as WorkflowDefinition;
      const event: WorkflowEvent =
        input.action === 'APPROVE'
          ? { type: 'APPROVE', remarks: input.remarks }
          : input.action === 'REJECT'
            ? { type: 'REJECT', remarks: input.remarks ?? '' }
            : { type: 'RETURN', remarks: input.remarks ?? '' };

      const res = transitionSubmission(
        definition,
        {
          status: sub.status,
          currentLevel: sub.current_level,
          returnLevel: sub.return_level,
          applicantId: sub.applicant_id,
          departmentId: sub.department_id,
        },
        wfActor,
        event,
      );

      if (!res.ok) {
        const body = { code: res.code, message: res.message };
        if (res.httpStatus === 400) throw new BadRequestException(body);
        if (res.httpStatus === 403) throw new ForbiddenException(body);
        throw new ConflictException(body);
      }

      await trx
        .updateTable('submissions')
        .set({
          status: res.nextState.status,
          current_level: res.nextState.currentLevel,
          return_level: res.nextState.returnLevel,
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
          level: res.actedLevel,
          action: input.action,
          actor_id: actor.sub,
          remarks: input.remarks?.trim() || null,
          from_status: sub.status,
          to_status: res.nextState.status,
        })
        .execute();

      const safeAuditPayload = {
        referenceNo: sub.reference_no,
        level: res.actedLevel,
        action: input.action,
        fromStatus: sub.status,
        toStatus: res.nextState.status,
      };

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: `workflow.${input.action.toLowerCase()}`,
        entityType: 'submission',
        entityId: sub.id,
        payload: safeAuditPayload,
      });

      await trx
        .insertInto('outbox')
        .values({
          tenant_id: tenantId,
          type: res.outboxType,
          payload: { submissionId: sub.id, ...safeAuditPayload },
        })
        .execute();

      return {
        id: sub.id,
        referenceNo: sub.reference_no,
        status: res.nextState.status,
        currentLevel: res.nextState.currentLevel,
        returnLevel: res.nextState.returnLevel,
        actedLevel: res.actedLevel,
        action: input.action,
      };
    });
  }
}
