import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  compileFormPackage,
  type FormIR,
  type PublishPlan,
} from '@formflow/schema-compiler';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import type { AccessTokenClaims } from '../auth/jwt-token.service';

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

    const existing = await withTenantContext(this.appDb, tenantId, (trx) =>
      this.loadLatestIR(trx, tenantId, initial.plan.ir.formCode),
    );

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

      // Extensible workflow publish gate: verify referenced designations exist if provided
      if (plan.ir.workflow) {
        const codes = plan.ir.workflow.levels.map((l) => l.designationCode);
        const found = await trx
          .selectFrom('designations')
          .select(['code'])
          .where('tenant_id', '=', tenantId)
          .where('code', 'in', codes)
          .execute();
        const foundSet = new Set(found.map((d) => d.code));
        const missing = codes.filter((c) => !foundSet.has(c));
        if (missing.length > 0) {
          throw new BadRequestException({
            code: 'E_DESIGNATION_NOT_FOUND',
            message: `Unknown designationCode(s): ${missing.join(', ')}`,
          });
        }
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

      await trx
        .insertInto('label_bundles')
        .values({
          tenant_id: tenantId,
          form_version_id: insertedVer.id,
          lang: 'en',
          bundle_version: 1,
          labels_json: plan.ir.labels.en,
        })
        .execute();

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
}
