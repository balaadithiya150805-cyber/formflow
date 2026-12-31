import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import { AUTH_TOKENS } from '../auth/auth.controller';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { withSuperAdminContext } from '../db/tenant-context';
import type {
  Database,
  PlanCode,
  ServiceRequestStatus,
} from '../db/types';

export interface UpdatePlanInput {
  name?: string;
  description?: string;
  priceMonthlyInr?: number;
  maxForms?: number;
  maxSubmissionsPerMonth?: number;
  maxApprovalLevels?: number;
  customBrandingEnabled?: boolean;
  prioritySupport?: boolean;
  isActive?: boolean;
}

export interface UpdateServiceRequestInput {
  status?: ServiceRequestStatus;
  adminNotes?: string | null;
}

@Injectable()
export class SuperAdminService {
  constructor(@Inject(AUTH_TOKENS.DB) private readonly db: Kysely<Database>) {}

  async getOverview() {
    return withSuperAdminContext(this.db, async (trx) => {
      const orgStats = await sql<{
        total_orgs: string;
        active_orgs: string;
        suspended_orgs: string;
      }>`
        SELECT
          count(*)::text AS total_orgs,
          count(*) FILTER (WHERE status = 'active')::text AS active_orgs,
          count(*) FILTER (WHERE status = 'suspended')::text AS suspended_orgs
        FROM tenants
        WHERE code <> 'platform'
      `.execute(trx);

      const revenueRes = await sql<{ total_revenue: string }>`
        SELECT COALESCE(SUM(si.amount_inr), 0)::text AS total_revenue
        FROM subscription_invoices si
        JOIN tenants t ON t.id = si.tenant_id
        WHERE si.status = 'paid' AND t.code <> 'platform'
      `.execute(trx);

      const formsRes = await sql<{ total_forms: string }>`
        SELECT count(*)::text AS total_forms
        FROM form_definitions fd
        JOIN tenants t ON t.id = fd.tenant_id
        WHERE fd.status = 'active' AND t.code <> 'platform'
      `.execute(trx);

      const subsRes = await sql<{ monthly_subs: string }>`
        SELECT count(*)::text AS monthly_subs
        FROM submissions s
        JOIN tenants t ON t.id = s.tenant_id
        WHERE s.created_at >= date_trunc('month', now()) AND t.code <> 'platform'
      `.execute(trx);

      const openSrRes = await sql<{ open_count: string }>`
        SELECT count(*)::text AS open_count
        FROM service_requests
        WHERE status IN ('submitted', 'in_review')
      `.execute(trx);

      const breakdownRes = await sql<{ code: PlanCode; count: string }>`
        SELECT sp.code, count(ts.id)::text AS count
        FROM subscription_plans sp
        LEFT JOIN tenant_subscriptions ts
          ON ts.plan_id = sp.id AND ts.status IN ('active', 'trialing')
        LEFT JOIN tenants t
          ON t.id = ts.tenant_id AND t.code <> 'platform'
        GROUP BY sp.code
      `.execute(trx);

      const planBreakdown: Record<PlanCode, number> = {
        starter: 0,
        growth: 0,
        enterprise: 0,
      };
      for (const row of breakdownRes.rows) {
        if (row.code in planBreakdown) {
          planBreakdown[row.code] = Number(row.count);
        }
      }

      return {
        totalOrganisations: Number(orgStats.rows[0]?.total_orgs ?? 0),
        activeOrganisations: Number(orgStats.rows[0]?.active_orgs ?? 0),
        suspendedOrganisations: Number(orgStats.rows[0]?.suspended_orgs ?? 0),
        totalRevenueInr: Number(revenueRes.rows[0]?.total_revenue ?? 0),
        totalPublishedForms: Number(formsRes.rows[0]?.total_forms ?? 0),
        monthlySubmissionsCount: Number(subsRes.rows[0]?.monthly_subs ?? 0),
        openServiceRequestsCount: Number(openSrRes.rows[0]?.open_count ?? 0),
        planBreakdown,
      };
    });
  }

  async listTenants(filters: { search?: string; status?: 'active' | 'suspended' }) {
    return withSuperAdminContext(this.db, async (trx) => {
      const searchLike = filters.search?.trim() ? `%${filters.search.trim().toLowerCase()}%` : null;
      const statusFilter = filters.status ?? null;

      const res = await sql<{
        id: string;
        code: string;
        name: string;
        status: 'active' | 'suspended';
        created_at: Date;
        plan_code: PlanCode | null;
        plan_name: string | null;
        price_monthly_inr: number | null;
        max_forms: number | null;
        max_submissions_per_month: number | null;
        active_forms_count: string;
        monthly_submissions_count: string;
        total_paid_inr: string;
      }>`
        SELECT
          t.id,
          t.code,
          t.name,
          t.status,
          t.created_at,
          sp.code AS plan_code,
          sp.name AS plan_name,
          sp.price_monthly_inr,
          sp.max_forms,
          sp.max_submissions_per_month,
          (
            SELECT count(*)::text FROM form_definitions fd
            WHERE fd.tenant_id = t.id AND fd.status = 'active'
          ) AS active_forms_count,
          (
            SELECT count(*)::text FROM submissions s
            WHERE s.tenant_id = t.id AND s.created_at >= date_trunc('month', now())
          ) AS monthly_submissions_count,
          (
            SELECT COALESCE(SUM(si.amount_inr), 0)::text FROM subscription_invoices si
            WHERE si.tenant_id = t.id AND si.status = 'paid'
          ) AS total_paid_inr
        FROM tenants t
        LEFT JOIN tenant_subscriptions ts
          ON ts.tenant_id = t.id AND ts.status IN ('active', 'trialing')
        LEFT JOIN subscription_plans sp
          ON sp.id = ts.plan_id
        WHERE t.code <> 'platform'
          AND (${statusFilter}::text IS NULL OR t.status = ${statusFilter})
          AND (
            ${searchLike}::text IS NULL
            OR lower(t.name) LIKE ${searchLike}
            OR lower(t.code) LIKE ${searchLike}
          )
        ORDER BY t.created_at DESC
      `.execute(trx);

      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        status: r.status,
        createdAt: r.created_at,
        planCode: r.plan_code ?? 'starter',
        planName: r.plan_name ?? 'Unassigned',
        priceMonthlyInr: r.price_monthly_inr ?? 0,
        activeFormsCount: Number(r.active_forms_count),
        maxForms: r.max_forms ?? 3,
        monthlySubmissionsCount: Number(r.monthly_submissions_count),
        maxSubmissionsPerMonth: r.max_submissions_per_month ?? 200,
        totalPaidInr: Number(r.total_paid_inr),
      }));
    });
  }

  async updateTenantStatus(
    actor: AccessTokenClaims,
    tenantId: string,
    status: 'active' | 'suspended',
  ) {
    return withSuperAdminContext(this.db, async (trx) => {
      const tenant = await trx
        .selectFrom('tenants')
        .select(['id', 'code', 'name', 'status'])
        .where('id', '=', tenantId)
        .executeTakeFirst();

      if (!tenant) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Organisation not found' });
      }
      if (tenant.code === 'platform') {
        throw new BadRequestException({
          code: 'E_PLATFORM_PROTECTED',
          message: 'The internal platform organisation cannot be suspended.',
        });
      }

      await trx
        .updateTable('tenants')
        .set({ status })
        .where('id', '=', tenantId)
        .execute();

      // Write audit log in target tenant context so audit_logs RLS remains strictly tenant-scoped
      await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`.execute(trx);
      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: status === 'suspended' ? 'tenant.suspended' : 'tenant.activated',
        entityType: 'tenant',
        entityId: tenantId,
        payload: { tenantCode: tenant.code, previousStatus: tenant.status, nextStatus: status },
      });

      return { id: tenant.id, code: tenant.code, name: tenant.name, status };
    });
  }

  async overrideTenantPlan(
    actor: AccessTokenClaims,
    tenantId: string,
    planCode: PlanCode,
    note?: string,
  ) {
    return withSuperAdminContext(this.db, async (trx) => {
      const tenant = await trx
        .selectFrom('tenants')
        .select(['id', 'code', 'name'])
        .where('id', '=', tenantId)
        .executeTakeFirst();

      if (!tenant || tenant.code === 'platform') {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Organisation not found' });
      }

      const plan = await trx
        .selectFrom('subscription_plans')
        .selectAll()
        .where('code', '=', planCode)
        .executeTakeFirst();

      if (!plan) {
        throw new NotFoundException({ code: 'E_PLAN_NOT_FOUND', message: 'Plan not found' });
      }

      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

      const currentSub = await trx
        .selectFrom('tenant_subscriptions')
        .select(['id'])
        .where('tenant_id', '=', tenantId)
        .where('status', 'in', ['active', 'trialing'])
        .limit(1)
        .executeTakeFirst();

      let subscriptionId: string;
      if (currentSub) {
        subscriptionId = currentSub.id;
        await trx
          .updateTable('tenant_subscriptions')
          .set({
            plan_id: plan.id,
            status: 'active',
            current_period_start: now,
            current_period_end: periodEnd,
            updated_at: now,
          })
          .where('id', '=', subscriptionId)
          .execute();
      } else {
        const inserted = await trx
          .insertInto('tenant_subscriptions')
          .values({
            tenant_id: tenantId,
            plan_id: plan.id,
            status: 'active',
            billing_cycle: 'monthly',
            current_period_start: now,
            current_period_end: periodEnd,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        subscriptionId = inserted.id;
      }

      const year = new Date().getUTCFullYear();
      const seqRes = await sql<{ nextval: string }>`
        SELECT nextval('invoice_number_seq')::text AS nextval
      `.execute(trx);
      const invoiceNumber = `FF-${year}-${(seqRes.rows[0]?.nextval ?? '1').padStart(4, '0')}`;
      const ref = `OVR-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

      await trx
        .insertInto('subscription_invoices')
        .values({
          tenant_id: tenantId,
          subscription_id: subscriptionId,
          invoice_number: invoiceNumber,
          plan_code: plan.code,
          plan_name: plan.name,
          amount_inr: plan.price_monthly_inr,
          currency: 'INR',
          status: 'paid',
          payment_method: 'manual_override',
          payment_reference: ref,
        })
        .execute();

      await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`.execute(trx);
      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'tenant.plan_overridden',
        entityType: 'tenant_subscription',
        entityId: subscriptionId,
        payload: {
          planCode: plan.code,
          invoiceNumber,
          note: note?.trim() || null,
        },
      });

      return {
        tenantId,
        planCode: plan.code,
        planName: plan.name,
        invoiceNumber,
      };
    });
  }

  async listPlans() {
    const rows = await this.db
      .selectFrom('subscription_plans')
      .select([
        'id',
        'code',
        'name',
        'description',
        'price_monthly_inr',
        'max_forms',
        'max_submissions_per_month',
        'max_approval_levels',
        'custom_branding_enabled',
        'priority_support',
        'is_active',
      ])
      .orderBy('price_monthly_inr', 'asc')
      .execute();

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      priceMonthlyInr: r.price_monthly_inr,
      maxForms: r.max_forms,
      maxSubmissionsPerMonth: r.max_submissions_per_month,
      maxApprovalLevels: r.max_approval_levels,
      customBrandingEnabled: r.custom_branding_enabled,
      prioritySupport: r.priority_support,
      isActive: r.is_active,
    }));
  }

  async updatePlan(planId: string, input: UpdatePlanInput) {
    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name.trim();
    if (input.description !== undefined) updates.description = input.description.trim();
    if (input.priceMonthlyInr !== undefined) updates.price_monthly_inr = input.priceMonthlyInr;
    if (input.maxForms !== undefined) updates.max_forms = input.maxForms;
    if (input.maxSubmissionsPerMonth !== undefined) {
      updates.max_submissions_per_month = input.maxSubmissionsPerMonth;
    }
    if (input.maxApprovalLevels !== undefined) updates.max_approval_levels = input.maxApprovalLevels;
    if (input.customBrandingEnabled !== undefined) {
      updates.custom_branding_enabled = input.customBrandingEnabled;
    }
    if (input.prioritySupport !== undefined) updates.priority_support = input.prioritySupport;
    if (input.isActive !== undefined) updates.is_active = input.isActive;

    const updated = await this.db
      .updateTable('subscription_plans')
      .set(updates)
      .where('id', '=', planId)
      .returning([
        'id',
        'code',
        'name',
        'description',
        'price_monthly_inr',
        'max_forms',
        'max_submissions_per_month',
        'max_approval_levels',
        'custom_branding_enabled',
        'priority_support',
        'is_active',
      ])
      .executeTakeFirst();

    if (!updated) {
      throw new NotFoundException({ code: 'E_PLAN_NOT_FOUND', message: 'Plan not found' });
    }

    return {
      id: updated.id,
      code: updated.code,
      name: updated.name,
      description: updated.description,
      priceMonthlyInr: updated.price_monthly_inr,
      maxForms: updated.max_forms,
      maxSubmissionsPerMonth: updated.max_submissions_per_month,
      maxApprovalLevels: updated.max_approval_levels,
      customBrandingEnabled: updated.custom_branding_enabled,
      prioritySupport: updated.priority_support,
      isActive: updated.is_active,
    };
  }

  async listServiceRequests() {
    return withSuperAdminContext(this.db, async (trx) => {
      const res = await sql<{
        id: string;
        tenant_id: string;
        tenant_code: string;
        org_name: string;
        requester_email: string;
        service_type: string;
        title: string;
        details: string;
        status: ServiceRequestStatus;
        admin_notes: string | null;
        created_at: Date;
        updated_at: Date;
      }>`
        SELECT
          sr.id,
          sr.tenant_id,
          t.code AS tenant_code,
          t.name AS org_name,
          i.email AS requester_email,
          sr.service_type,
          sr.title,
          sr.details,
          sr.status,
          sr.admin_notes,
          sr.created_at,
          sr.updated_at
        FROM service_requests sr
        JOIN tenants t ON t.id = sr.tenant_id
        JOIN identities i ON i.id = sr.requested_by_user_id
        ORDER BY sr.created_at DESC
        LIMIT 100
      `.execute(trx);

      return res.rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        tenantCode: r.tenant_code,
        orgName: r.org_name,
        requesterEmail: r.requester_email,
        serviceType: r.service_type,
        title: r.title,
        details: r.details,
        status: r.status,
        adminNotes: r.admin_notes,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    });
  }

  async updateServiceRequest(id: string, input: UpdateServiceRequestInput) {
    return withSuperAdminContext(this.db, async (trx) => {
      const updates: Record<string, unknown> = { updated_at: new Date() };
      if (input.status !== undefined) updates.status = input.status;
      if (input.adminNotes !== undefined) updates.admin_notes = input.adminNotes;

      const updated = await trx
        .updateTable('service_requests')
        .set(updates)
        .where('id', '=', id)
        .returning(['id', 'status', 'admin_notes', 'updated_at'])
        .executeTakeFirst();

      if (!updated) {
        throw new NotFoundException({
          code: 'E_NOT_FOUND',
          message: 'Service request not found',
        });
      }

      return {
        id: updated.id,
        status: updated.status,
        adminNotes: updated.admin_notes,
        updatedAt: updated.updated_at,
      };
    });
  }
}
