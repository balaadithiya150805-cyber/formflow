import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { WorkflowDefinition } from '@formflow/form-package-spec';
import {
  compileFormPackage,
  quoteIdent,
  type FormIR,
  type PublishPlan,
} from '@formflow/schema-compiler';
import { verifyWorkflowDefinition } from '@formflow/workflow-verifier';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import { checkFormPublishQuotaInTx } from '../billing/quota.helper';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import {
  countActiveOfficersByDesignation,
  mapActiveAssigneesByLevel,
} from '../workflow/org-directory.helper';

export const SCHEMA_HUB_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
  DDL_DB: 'FORMFLOW_DDL_DB',
} as const;

export function tenantKeyFromId(tenantId: string): string {
  return tenantId.replace(/-/g, '').slice(0, 8).toLowerCase();
}

export interface PublishResult {
  formDefinitionId: string;
  formVersionId: string;
  formCode: string;
  version: number;
  generation: number;
  physicalTable: string;
  diff: PublishPlan['diff'];
}

@Injectable()
export class SchemaHubService {
  constructor(
    @Inject(SCHEMA_HUB_TOKENS.APP_DB) private readonly appDb: Kysely<Database>,
    @Inject(SCHEMA_HUB_TOKENS.DDL_DB) private readonly ddlDb: Kysely<Database>,
  ) {}

  private async loadLatestIR(
    trx: Transaction<Database>,
    tenantId: string,
    formCode: string,
  ): Promise<{ definitionId: string; ir: FormIR; latestVersion: number } | null> {
    const def = await trx
      .selectFrom('form_definitions')
      .select(['id', 'latest_version'])
      .where('tenant_id', '=', tenantId)
      .where('code', '=', formCode)
      .executeTakeFirst();

    if (!def) return null;

    const ver = await trx
      .selectFrom('form_versions')
      .select(['ir_json', 'version'])
      .where('tenant_id', '=', tenantId)
      .where('form_definition_id', '=', def.id)
      .orderBy('version', 'desc')
      .limit(1)
      .executeTakeFirst();

    if (!ver) return null;
    return {
      definitionId: def.id,
      ir: ver.ir_json as unknown as FormIR,
      latestVersion: ver.version,
    };
  }

  private async verifyWorkflowGateInTx(
    trx: Transaction<Database>,
    tenantId: string,
    workflow: WorkflowDefinition,
  ): Promise<void> {
    const countsByCode = await countActiveOfficersByDesignation(trx, tenantId);
    const activeAssigneesByLevel = mapActiveAssigneesByLevel(workflow, countsByCode);

    const verified = verifyWorkflowDefinition(workflow, activeAssigneesByLevel);
    if (!verified.ok) {
      throw new BadRequestException({
        code: verified.errors[0]?.code ?? 'E_WORKFLOW_INVALID',
        message: verified.errors[0]?.message ?? 'Workflow verification failed',
        details: verified.errors,
      });
    }
  }

  /**
   * Dry-run preview: executes ZERO DDL and returns either structured JSON-Pointer
   * compilation errors or the complete deterministic PublishPlan.
   */
  async preview(tenantId: string, rawPackage: unknown): Promise<PublishPlan> {
    const initial = compileFormPackage(rawPackage, undefined, {
      tenantKey: tenantKeyFromId(tenantId),
    });
    if (!initial.ok) {
      throw new BadRequestException({
        code: 'E_PACKAGE_INVALID',
        message: 'Form Package validation failed',
        details: initial.errors,
      });
    }

    const existing = await withTenantContext(this.appDb, tenantId, async (trx) => {
      if (initial.plan.ir.workflow) {
        await this.verifyWorkflowGateInTx(trx, tenantId, initial.plan.ir.workflow);
      }
      return this.loadLatestIR(trx, tenantId, initial.plan.ir.formCode);
    });

    if (!existing) {
      return initial.plan;
    }

    const diffed = compileFormPackage(rawPackage, existing.ir, {
      tenantKey: tenantKeyFromId(tenantId),
    });
    if (!diffed.ok) {
      throw new BadRequestException({
        code: 'E_PACKAGE_INVALID',
        message: 'Form Package validation failed',
        details: diffed.errors,
      });
    }
    return diffed.plan;
  }

  /**
   * Executes DDL + immutable registry writes + audit event inside ONE
   * transaction on the formflow_ddl connection, guarded by an advisory lock.
   */
  async publish(
    actor: AccessTokenClaims,
    rawPackage: unknown,
    injectBeforeCommit?: (trx: Transaction<Database>) => Promise<void>,
  ): Promise<PublishResult> {
    const tenantId = actor.tenantId;
    const tenantKey = tenantKeyFromId(tenantId);

    const preflight = compileFormPackage(rawPackage, undefined, { tenantKey });
    if (!preflight.ok) {
      throw new BadRequestException({
        code: 'E_PACKAGE_INVALID',
        message: 'Form Package validation failed',
        details: preflight.errors,
      });
    }

    const formCode = preflight.plan.ir.formCode;

    return this.ddlDb.transaction().execute(async (trx) => {
      await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`.execute(trx);
      await sql`SET LOCAL lock_timeout = '5s'`.execute(trx);
      await sql`SELECT pg_advisory_xact_lock(hashtext(${`publish:${tenantId}:${formCode}`}))`.execute(
        trx,
      );

      const existing = await this.loadLatestIR(trx, tenantId, formCode);
      const compiled = compileFormPackage(rawPackage, existing?.ir, { tenantKey });
      if (!compiled.ok) {
        throw new BadRequestException({
          code: 'E_PACKAGE_INVALID',
          message: 'Form Package validation failed',
          details: compiled.errors,
        });
      }

      const plan = compiled.plan;
      const nextVersion = existing ? existing.latestVersion + 1 : plan.ir.version;

      // Subscription plan quota check (max_forms for new form codes & max_approval_levels)
      await checkFormPublishQuotaInTx(trx, tenantId, {
        isNewFormCode: !existing,
        workflowLevelsCount: plan.ir.workflow?.levels?.length ?? 0,
      });

      // Workflow publish gate: verify sequential levels and active officer assignee pools
      if (plan.ir.workflow) {
        await this.verifyWorkflowGateInTx(trx, tenantId, plan.ir.workflow);
      }

      for (const stmt of plan.ddl) {
        await sql.raw(stmt).execute(trx);
      }

      if (injectBeforeCommit) {
        await injectBeforeCommit(trx);
      }

      let definitionId: string;
      if (existing) {
        definitionId = existing.definitionId;
        await trx
          .updateTable('form_definitions')
          .set({
            name: plan.ir.name,
            latest_version: nextVersion,
            latest_generation: plan.ir.generation,
          })
          .where('id', '=', definitionId)
          .where('tenant_id', '=', tenantId)
          .execute();
      } else {
        const insertedDef = await trx
          .insertInto('form_definitions')
          .values({
            tenant_id: tenantId,
            code: formCode,
            name: plan.ir.name,
            latest_version: nextVersion,
            latest_generation: plan.ir.generation,
            status: 'active',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        definitionId = insertedDef.id;
      }

      const rawPkgObj = (typeof rawPackage === 'string'
        ? JSON.parse(rawPackage)
        : rawPackage) as { formSchema: Record<string, unknown> };

      const insertedVer = await trx
        .insertInto('form_versions')
        .values({
          tenant_id: tenantId,
          form_definition_id: definitionId,
          version: nextVersion,
          generation: plan.ir.generation,
          physical_table: plan.ir.physicalTable,
          form_schema: rawPkgObj.formSchema ?? {},
          ui_schema: plan.ir.uiSchema,
          ir_json: plan.ir as unknown as Record<string, unknown>,
          diff_json: plan.diff as unknown as Record<string, unknown>,
          status: 'published',
          published_by: actor.sub,
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      if (plan.ir.workflow) {
        await trx
          .insertInto('workflow_versions')
          .values({
            tenant_id: tenantId,
            form_version_id: insertedVer.id,
            definition_json: plan.ir.workflow as unknown as Record<string, unknown>,
          })
          .execute();
      }

      for (const lang of plan.ir.languages) {
        const bundle = plan.ir.labels[lang];
        if (!bundle) continue;
        await trx
          .insertInto('label_bundles')
          .values({
            tenant_id: tenantId,
            form_version_id: insertedVer.id,
            lang,
            bundle_version: 1,
            labels_json: bundle,
          })
          .execute();
      }

      await trx
        .insertInto('route_registry')
        .values({
          tenant_id: tenantId,
          form_version_id: insertedVer.id,
          form_code: formCode,
          routes_json: JSON.stringify(plan.routes) as unknown as unknown[],
          openapi_json: plan.openApi as unknown as Record<string, unknown>,
        })
        .execute();

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'form.published',
        entityType: 'form_version',
        entityId: insertedVer.id,
        payload: {
          formCode,
          version: nextVersion,
          generation: plan.ir.generation,
          classification: plan.diff.classification,
        },
      });

      return {
        formDefinitionId: definitionId,
        formVersionId: insertedVer.id,
        formCode,
        version: nextVersion,
        generation: plan.ir.generation,
        physicalTable: plan.ir.physicalTable,
        diff: plan.diff,
      };
    });
  }

  async listForms(tenantId: string) {
    return withTenantContext(this.appDb, tenantId, (trx) =>
      trx
        .selectFrom('form_definitions')
        .select(['id', 'code', 'name', 'latest_version', 'latest_generation', 'status', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .orderBy('created_at', 'desc')
        .execute(),
    );
  }

  async getFormById(tenantId: string, formId: string) {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const def = await trx
        .selectFrom('form_definitions')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('id', '=', formId)
        .executeTakeFirst();

      if (!def) return null;

      const versions = await trx
        .selectFrom('form_versions')
        .select(['id', 'version', 'generation', 'physical_table', 'diff_json', 'status', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .where('form_definition_id', '=', def.id)
        .orderBy('version', 'desc')
        .execute();

      return { ...def, versions };
    });
  }

  async getOpenApiByCode(tenantId: string, formCode: string) {
    return withTenantContext(this.appDb, tenantId, async (trx) => {
      const row = await trx
        .selectFrom('route_registry')
        .select(['openapi_json'])
        .where('tenant_id', '=', tenantId)
        .where('form_code', '=', formCode)
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst();

      return row?.openapi_json ?? null;
    });
  }

  /**
   * Permanently deletes a tenant-scoped form (draft + published versions, workflow/label/route
   * registry rows, submissions/revisions/actions/attachments, ref_counters, and generated
   * physical tables in forms.*) inside one transaction on formflow_ddl.
   */
  async deleteFormByCode(
    actor: AccessTokenClaims,
    formCode: string,
  ): Promise<{ deleted: true; formCode: string }> {
    const tenantId = actor.tenantId;
    const expectedPrefix = `t_${tenantKeyFromId(tenantId)}_f_${formCode}_g`;
    const safeTableRegex = /^t_[a-f0-9]{8}_f_[a-z0-9]{1,12}_g[0-9]+(_[a-z][a-z0-9_]{0,40})?$/;

    return withTenantContext(this.ddlDb, tenantId, async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(hashtext(${tenantId} || ':' || ${formCode}))`.execute(trx);

      const def = await trx
        .selectFrom('form_definitions')
        .select(['id', 'code', 'name'])
        .where('tenant_id', '=', tenantId)
        .where('code', '=', formCode)
        .executeTakeFirst();

      const draft = await trx
        .selectFrom('form_drafts')
        .select(['id'])
        .where('tenant_id', '=', tenantId)
        .where('code', '=', formCode)
        .executeTakeFirst();

      if (!def && !draft) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
      }

      const childTables = new Set<string>();
      const parentTables = new Set<string>();

      if (def) {
        const versions = await trx
          .selectFrom('form_versions')
          .select(['id', 'physical_table', 'ir_json'])
          .where('tenant_id', '=', tenantId)
          .where('form_definition_id', '=', def.id)
          .execute();

        const versionIds = versions.map((v) => v.id);
        for (const v of versions) {
          parentTables.add(v.physical_table);
          const ir = v.ir_json as unknown as Partial<FormIR> | null;
          if (ir?.childGroups && Array.isArray(ir.childGroups)) {
            for (const cg of ir.childGroups) {
              if (typeof cg.tableName === 'string') {
                childTables.add(cg.tableName);
              }
            }
          }
        }

        const subs = await trx
          .selectFrom('submissions')
          .select(['id'])
          .where('tenant_id', '=', tenantId)
          .where('form_definition_id', '=', def.id)
          .execute();
        const subIds = subs.map((s) => s.id);

        await trx
          .deleteFrom('submission_attachments')
          .where('tenant_id', '=', tenantId)
          .where('form_code', '=', formCode)
          .execute();

        if (subIds.length > 0) {
          await trx
            .deleteFrom('workflow_actions')
            .where('tenant_id', '=', tenantId)
            .where('submission_id', 'in', subIds)
            .execute();

          await trx
            .deleteFrom('submission_revisions')
            .where('tenant_id', '=', tenantId)
            .where('submission_id', 'in', subIds)
            .execute();

          await trx
            .deleteFrom('submissions')
            .where('tenant_id', '=', tenantId)
            .where('form_definition_id', '=', def.id)
            .execute();
        }

        if (versionIds.length > 0) {
          await trx
            .deleteFrom('route_registry')
            .where('tenant_id', '=', tenantId)
            .where('form_version_id', 'in', versionIds)
            .execute();

          await trx
            .deleteFrom('label_bundles')
            .where('tenant_id', '=', tenantId)
            .where('form_version_id', 'in', versionIds)
            .execute();

          await trx
            .deleteFrom('workflow_versions')
            .where('tenant_id', '=', tenantId)
            .where('form_version_id', 'in', versionIds)
            .execute();

          await trx
            .deleteFrom('form_versions')
            .where('tenant_id', '=', tenantId)
            .where('form_definition_id', '=', def.id)
            .execute();
        }

        await trx
          .deleteFrom('form_definitions')
          .where('tenant_id', '=', tenantId)
          .where('id', '=', def.id)
          .execute();

        await trx
          .deleteFrom('ref_counters')
          .where('tenant_id', '=', tenantId)
          .where('form_code', '=', formCode)
          .execute();

        for (const tbl of [...childTables, ...parentTables]) {
          if (tbl.startsWith(expectedPrefix) && safeTableRegex.test(tbl)) {
            await sql.raw(`DROP TABLE IF EXISTS "forms".${quoteIdent(tbl)}`).execute(trx);
          }
        }
      }

      if (draft) {
        await trx
          .deleteFrom('form_drafts')
          .where('tenant_id', '=', tenantId)
          .where('code', '=', formCode)
          .execute();
      }

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'form.deleted',
        entityType: 'form_definition',
        entityId: def?.id ?? draft!.id,
        payload: { formCode, hadPublished: Boolean(def), hadDraft: Boolean(draft) },
      });

      return { deleted: true, formCode };
    });
  }
}
