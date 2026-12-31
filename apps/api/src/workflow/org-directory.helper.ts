import type { WorkflowDefinition } from '@formflow/form-package-spec';
import type { Kysely, Transaction } from 'kysely';
import type { Database } from '../db/types';

export type DbExecutor = Kysely<Database> | Transaction<Database>;

export interface OrgDepartment {
  id: string;
  code: string;
  name: string;
}

export interface OrgDesignation {
  id: string;
  code: string;
  name: string;
}

export interface OrgDirectoryResult {
  departments: OrgDepartment[];
  designations: OrgDesignation[];
  officerCountsByDesignation: Record<string, number>;
}

/**
 * Shared executor-agnostic helper for counting active eligible officers per designation
 * inside a tenant's RLS context. Used by both SchemaHubService (publish gate) and
 * StudioService (live workflow verification & org directory).
 */
export async function countActiveOfficersByDesignation(
  db: DbExecutor,
  tenantId: string,
): Promise<Record<string, number>> {
  const rows = await db
    .selectFrom('memberships as m')
    .innerJoin('identities as i', 'i.id', 'm.identity_id')
    .innerJoin('designations as d', 'd.id', 'm.designation_id')
    .select(['d.code as designation_code'])
    .where('m.tenant_id', '=', tenantId)
    .where('m.status', '=', 'active')
    .where('i.status', '=', 'active')
    .where('m.role', 'in', ['officer', 'tenant_admin'])
    .execute();

  const counts: Record<string, number> = {};
  for (const r of rows) {
    counts[r.designation_code] = (counts[r.designation_code] ?? 0) + 1;
  }
  return counts;
}

export function mapActiveAssigneesByLevel(
  workflow: WorkflowDefinition,
  countsByDesignation: Readonly<Record<string, number>>,
): Record<number, number> {
  const out: Record<number, number> = {};
  for (const lvl of workflow.levels) {
    out[lvl.level] = countsByDesignation[lvl.designationCode] ?? 0;
  }
  return out;
}

export async function loadTenantOrgDirectory(
  db: DbExecutor,
  tenantId: string,
): Promise<OrgDirectoryResult> {
  const [departments, designations, officerCountsByDesignation] = await Promise.all([
    db
      .selectFrom('departments')
      .select(['id', 'code', 'name'])
      .where('tenant_id', '=', tenantId)
      .orderBy('name', 'asc')
      .execute(),
    db
      .selectFrom('designations')
      .select(['id', 'code', 'name'])
      .where('tenant_id', '=', tenantId)
      .orderBy('name', 'asc')
      .execute(),
    countActiveOfficersByDesignation(db, tenantId),
  ]);

  return {
    departments,
    designations,
    officerCountsByDesignation,
  };
}
