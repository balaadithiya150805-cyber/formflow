import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { WorkflowDefinition } from '@formflow/form-package-spec';
import { verifyWorkflowDefinition } from '@formflow/workflow-verifier';
import type { Kysely } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import {
  countActiveOfficersByDesignation,
  loadTenantOrgDirectory,
  mapActiveAssigneesByLevel,
} from '../workflow/org-directory.helper';

export const STUDIO_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
} as const;

export interface DraftInput {
  code: string;
  name: string;
  builderModel: Record<string, unknown>;
  workflow?: Record<string, unknown> | null;
  labels?: Record<string, unknown>;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

@Injectable()
export class FormStudioService {
  constructor(@Inject(STUDIO_TOKENS.APP_DB) private readonly appDb: Kysely<Database>) {}

  async listDrafts(tenantId: string) {
    return withTenantContext(this.appDb, tenantId, (trx) =>
      trx
        .selectFrom('form_drafts')
        .select(['id', 'code', 'name', 'updated_by', 'created_at', 'updated_at'])
        .where('tenant_id', '=', tenantId)
        .orderBy('updated_at', 'desc')
        .execute(),
    );
  }

  async getDraft(tenantId: string, draftId: string) {
    return withTenantContext(this.appDb, tenantId, (trx) =>
      trx
        .selectFrom('form_drafts')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('id', '=', draftId)
        .executeTakeFirst(),
    );
  }

  async createDraft(actor: AccessTokenClaims, input: DraftInput) {
    try {
      return await withTenantContext(this.appDb, actor.tenantId, async (trx) => {
        const inserted = await trx
          .insertInto('form_drafts')
          .values({
            tenant_id: actor.tenantId,
            code: input.code,
            name: input.name,
            builder_model_json: input.builderModel,
            workflow_json: input.workflow ?? null,
            labels_json: input.labels ?? {},
            updated_by: actor.sub,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        await appendAuditEventInTx(trx, {
          tenantId: actor.tenantId,
          actorId: actor.sub,
          actorRole: actor.role,
          action: 'draft.saved',
          entityType: 'form_draft',
          entityId: inserted.id,
          payload: { code: input.code },
        });

        return inserted;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'E_DRAFT_CODE_EXISTS',
          message: `Draft with code '${input.code}' already exists in this tenant`,
        });
      }
      throw err;
    }
  }

  async updateDraft(actor: AccessTokenClaims, draftId: string, input: DraftInput) {
    try {
      return await withTenantContext(this.appDb, actor.tenantId, async (trx) => {
        const updated = await trx
          .updateTable('form_drafts')
          .set({
            code: input.code,
            name: input.name,
            builder_model_json: input.builderModel,
            workflow_json: input.workflow ?? null,
            labels_json: input.labels ?? {},
            updated_by: actor.sub,
            updated_at: new Date(),
          })
          .where('id', '=', draftId)
          .where('tenant_id', '=', actor.tenantId)
          .returningAll()
          .executeTakeFirst();

        if (!updated) {
          throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Draft not found' });
        }

        await appendAuditEventInTx(trx, {
          tenantId: actor.tenantId,
          actorId: actor.sub,
          actorRole: actor.role,
          action: 'draft.saved',
          entityType: 'form_draft',
          entityId: updated.id,
          payload: { code: input.code },
        });

        return updated;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'E_DRAFT_CODE_EXISTS',
          message: `Draft with code '${input.code}' already exists in this tenant`,
        });
      }
      throw err;
    }
  }

  async deleteDraft(actor: AccessTokenClaims, draftId: string) {
    return withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const deleted = await trx
        .deleteFrom('form_drafts')
        .where('id', '=', draftId)
        .where('tenant_id', '=', actor.tenantId)
        .returning(['id', 'code'])
        .executeTakeFirst();

      if (!deleted) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Draft not found' });
      }

      await appendAuditEventInTx(trx, {
        tenantId: actor.tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'draft.deleted',
        entityType: 'form_draft',
        entityId: deleted.id,
        payload: { code: deleted.code },
      });

      return { deleted: true, id: deleted.id };
    });
  }

  async getOrgDirectory(tenantId: string) {
    return withTenantContext(this.appDb, tenantId, (trx) =>
      loadTenantOrgDirectory(trx, tenantId),
    );
  }

  async verifyWorkflow(tenantId: string, workflow: WorkflowDefinition) {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const countsByCode = await countActiveOfficersByDesignation(trx, tenantId);
      const activeAssigneesByLevel = mapActiveAssigneesByLevel(workflow, countsByCode);
      const verified = verifyWorkflowDefinition(workflow, activeAssigneesByLevel);

      return {
        ok: verified.ok,
        levels: workflow.levels.map((lvl) => ({
          level: lvl.level,
          designationCode: lvl.designationCode,
          departmentScope: lvl.departmentScope,
          activeCount: activeAssigneesByLevel[lvl.level] ?? 0,
        })),
        errors: verified.errors,
      };
    });
  }
}
