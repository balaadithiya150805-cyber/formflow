import { ForbiddenException } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import type { Database, PlanCode } from '../db/types';

export interface ActiveTenantPlan {
  subscriptionId: string;
  planId: string;
  planCode: PlanCode;
  planName: string;
  maxForms: number;
  maxSubmissionsPerMonth: number;
  maxApprovalLevels: number;
  customBrandingEnabled: boolean;
  prioritySupport: boolean;
}

export interface PlanLimitErrorPayload {
  code: 'PLAN_LIMIT_EXCEEDED';
  limitType: 'max_forms' | 'max_approval_levels' | 'max_submissions_per_month';
  current: number;
  limit: number;
  message: string;
}

export async function getActiveTenantPlanInTx(
  trx: Transaction<Database>,
  tenantId: string,
): Promise<ActiveTenantPlan | null> {
  const row = await trx
    .selectFrom('tenant_subscriptions as ts')
    .innerJoin('subscription_plans as sp', 'sp.id', 'ts.plan_id')
    .select([
      'ts.id as subscription_id',
      'sp.id as plan_id',
      'sp.code as plan_code',
      'sp.name as plan_name',
      'sp.max_forms',
      'sp.max_submissions_per_month',
      'sp.max_approval_levels',
      'sp.custom_branding_enabled',
      'sp.priority_support',
    ])
    .where('ts.tenant_id', '=', tenantId)
    .where('ts.status', 'in', ['active', 'trialing'])
    .limit(1)
    .executeTakeFirst();

  if (!row) return null;

  return {
    subscriptionId: row.subscription_id,
    planId: row.plan_id,
    planCode: row.plan_code,
    planName: row.plan_name,
    maxForms: row.max_forms,
    maxSubmissionsPerMonth: row.max_submissions_per_month,
    maxApprovalLevels: row.max_approval_levels,
    customBrandingEnabled: row.custom_branding_enabled,
    prioritySupport: row.priority_support,
  };
}

/**
 * Pure quota evaluation helper (unit-testable without DB).
 */
export function evaluateFormPublishQuota(
  plan: ActiveTenantPlan,
  params: {
    isNewFormCode: boolean;
    activeFormsCount: number;
    workflowLevelsCount: number;
  },
): PlanLimitErrorPayload | null {
  if (params.isNewFormCode && plan.maxForms !== -1) {
    if (params.activeFormsCount >= plan.maxForms) {
      return {
        code: 'PLAN_LIMIT_EXCEEDED',
        limitType: 'max_forms',
        current: params.activeFormsCount,
        limit: plan.maxForms,
        message: `Your ${plan.planName} plan allows up to ${plan.maxForms} active form(s). Upgrade your plan to publish more forms.`,
      };
    }
  }

  if (params.workflowLevelsCount > plan.maxApprovalLevels) {
    return {
      code: 'PLAN_LIMIT_EXCEEDED',
      limitType: 'max_approval_levels',
      current: params.workflowLevelsCount,
      limit: plan.maxApprovalLevels,
      message: `Your ${plan.planName} plan allows up to ${plan.maxApprovalLevels} approval level(s). Upgrade your plan to use more levels.`,
    };
  }

  return null;
}

/**
 * Pure monthly submission quota evaluation helper (unit-testable without DB).
 */
export function evaluateSubmissionQuota(
  plan: ActiveTenantPlan,
  monthlySubmissionsCount: number,
): PlanLimitErrorPayload | null {
  if (plan.maxSubmissionsPerMonth !== -1 && monthlySubmissionsCount >= plan.maxSubmissionsPerMonth) {
    return {
      code: 'PLAN_LIMIT_EXCEEDED',
      limitType: 'max_submissions_per_month',
      current: monthlySubmissionsCount,
      limit: plan.maxSubmissionsPerMonth,
      message: `Your ${plan.planName} plan allows up to ${plan.maxSubmissionsPerMonth} submission(s) per month. Upgrade your plan to accept more submissions.`,
    };
  }
  return null;
}

export async function checkFormPublishQuotaInTx(
  trx: Transaction<Database>,
  tenantId: string,
  params: { isNewFormCode: boolean; workflowLevelsCount: number },
): Promise<void> {
  const plan = await getActiveTenantPlanInTx(trx, tenantId);
  if (!plan) return;

  let activeFormsCount = 0;
  if (params.isNewFormCode && plan.maxForms !== -1) {
    const res = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM form_definitions
      WHERE tenant_id = ${tenantId}::uuid AND status = 'active'
    `.execute(trx);
    activeFormsCount = Number(res.rows[0]?.count ?? 0);
  }

  const violation = evaluateFormPublishQuota(plan, {
    isNewFormCode: params.isNewFormCode,
    activeFormsCount,
    workflowLevelsCount: params.workflowLevelsCount,
  });

  if (violation) {
    throw new ForbiddenException(violation);
  }
}

export async function checkMonthlySubmissionQuotaInTx(
  trx: Transaction<Database>,
  tenantId: string,
): Promise<void> {
  const plan = await getActiveTenantPlanInTx(trx, tenantId);
  if (!plan || plan.maxSubmissionsPerMonth === -1) return;

  const res = await sql<{ count: string }>`
    SELECT count(*)::text AS count
    FROM submissions
    WHERE tenant_id = ${tenantId}::uuid
      AND created_at >= date_trunc('month', now())
  `.execute(trx);
  const current = Number(res.rows[0]?.count ?? 0);

  const violation = evaluateSubmissionQuota(plan, current);
  if (violation) {
    throw new ForbiddenException(violation);
  }
}
