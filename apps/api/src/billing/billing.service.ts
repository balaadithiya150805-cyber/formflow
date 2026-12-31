import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import { AUTH_TOKENS } from '../auth/auth.controller';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import type {
  BrandingFilesInput,
  BrandingMetadataInput,
  BrandingService,
} from '../branding/branding.service';
import { withTenantContext } from '../db/tenant-context';
import type {
  BillingCycle,
  Database,
  PaymentMethod,
  PlanCode,
  ServiceRequestType,
} from '../db/types';
import type { PasswordHasher } from '../platform/ports';

export interface PublicPlanDto {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  priceMonthlyInr: number;
  maxForms: number;
  maxSubmissionsPerMonth: number;
  maxApprovalLevels: number;
  customBrandingEnabled: boolean;
  prioritySupport: boolean;
}

export interface SelfServeSubscribeInput {
  orgName: string;
  tenantCode: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  planCode: PlanCode;
  paymentMethod: PaymentMethod;
  billingCycle?: BillingCycle;
}

export interface ChangePlanInput {
  planCode: PlanCode;
  paymentMethod: PaymentMethod;
  billingCycle?: BillingCycle;
}

export interface CreateServiceRequestInput {
  serviceType: ServiceRequestType;
  title: string;
  details: string;
}

function makePaymentReference(method: PaymentMethod): string {
  const short = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  if (method === 'free_tier') return `FREE-${short}`;
  if (method === 'simulated_upi') return `UPI-SIM-${short}`;
  return `CARD-SIM-${short}`;
}

@Injectable()
export class BillingService {
  constructor(
    @Inject(AUTH_TOKENS.DB) private readonly db: Kysely<Database>,
    @Inject(AUTH_TOKENS.HASHER) private readonly hasher: PasswordHasher,
  ) {}

  private async nextInvoiceNumber(trx: Transaction<Database>): Promise<string> {
    const year = new Date().getUTCFullYear();
    const res = await sql<{ nextval: string }>`
      SELECT nextval('invoice_number_seq')::text AS nextval
    `.execute(trx);
    const seq = (res.rows[0]?.nextval ?? '1').padStart(4, '0');
    return `FF-${year}-${seq}`;
  }

  private resolvePaymentMethodOrThrow(priceMonthlyInr: number, requested: PaymentMethod): PaymentMethod {
    if (priceMonthlyInr === 0) {
      return 'free_tier';
    }
    if (requested === 'free_tier') {
      throw new BadRequestException({
        code: 'E_PAYMENT_METHOD_REQUIRED',
        message: 'Paid plans require a simulated UPI or Card payment method.',
      });
    }
    return requested;
  }

  async listPublicPlans(): Promise<PublicPlanDto[]> {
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
      ])
      .where('is_active', '=', true)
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
    }));
  }

  async selfServeSubscribe(
    input: SelfServeSubscribeInput,
    branding?: {
      brandingService: BrandingService;
      metadata: BrandingMetadataInput;
      files: BrandingFilesInput;
    },
  ): Promise<{
    tenantCode: string;
    adminEmail: string;
    planCode: PlanCode;
    invoiceNumber: string;
    logoUrl: string | null;
  }> {
    const tenantCode = input.tenantCode.trim().toLowerCase();
    const adminEmail = input.adminEmail.trim().toLowerCase();
    const billingCycle: BillingCycle = input.billingCycle ?? 'monthly';

    const plan = await this.db
      .selectFrom('subscription_plans')
      .selectAll()
      .where('code', '=', input.planCode)
      .where('is_active', '=', true)
      .executeTakeFirst();

    if (!plan) {
      throw new NotFoundException({
        code: 'E_PLAN_NOT_FOUND',
        message: 'Selected subscription plan was not found.',
      });
    }

    const paymentMethod = this.resolvePaymentMethodOrThrow(
      plan.price_monthly_inr,
      input.paymentMethod,
    );

    const existingTenant = await this.db
      .selectFrom('tenants')
      .select('id')
      .where('code', '=', tenantCode)
      .executeTakeFirst();

    if (existingTenant) {
      throw new ConflictException({
        code: 'E_TENANT_EXISTS',
        message: `Organisation code "${tenantCode}" is already taken.`,
      });
    }

    const existingIdentity = await this.db
      .selectFrom('identities')
      .select('id')
      .where('email', '=', adminEmail)
      .executeTakeFirst();

    if (existingIdentity) {
      throw new ConflictException({
        code: 'E_EMAIL_EXISTS',
        message: 'An account with this email address already exists.',
      });
    }

    const passwordHash = await this.hasher.hash(input.adminPassword);
    const tenantId = randomUUID();
    const periodStart = new Date();
    const periodEnd = new Date(
      periodStart.getTime() + (billingCycle === 'annual' ? 365 : 30) * 24 * 60 * 60 * 1000,
    );

    const uploadedBranding =
      branding && plan.custom_branding_enabled
        ? await branding.brandingService.uploadBrandingFiles(tenantId, branding.files)
        : {};

    try {
      return await this.db.transaction().execute(async (trx) => {
        await sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`.execute(trx);

        await trx
          .insertInto('tenants')
          .values({
            id: tenantId,
            code: tenantCode,
            name: input.orgName.trim(),
            status: 'active',
          })
          .execute();

        const dept = await trx
          .insertInto('departments')
          .values({
            tenant_id: tenantId,
            code: 'general',
            name: 'General Section',
          })
          .returning('id')
          .executeTakeFirstOrThrow();

        const standardDesignations = [
          { code: 'L1_OFFICER', name: 'L1 Officer' },
          { code: 'L2_OFFICER', name: 'L2 Officer' },
          { code: 'L3_OFFICER', name: 'L3 Officer' },
          { code: 'L4_OFFICER', name: 'L4 Officer' },
          { code: 'L5_OFFICER', name: 'L5 Officer' },
        ];
        for (const d of standardDesignations) {
          await trx
            .insertInto('designations')
            .values({
              tenant_id: tenantId,
              code: d.code,
              name: d.name,
            })
            .execute();
        }

        const identity = await trx
          .insertInto('identities')
          .values({
            email: adminEmail,
            password_hash: passwordHash,
            display_name: input.adminName.trim(),
            status: 'active',
          })
          .returning('id')
          .executeTakeFirstOrThrow();

        await trx
          .insertInto('memberships')
          .values({
            tenant_id: tenantId,
            identity_id: identity.id,
            role: 'tenant_admin',
            department_id: dept.id,
            designation_id: null,
            status: 'active',
          })
          .execute();

        const sub = await trx
          .insertInto('tenant_subscriptions')
          .values({
            tenant_id: tenantId,
            plan_id: plan.id,
            status: 'active',
            billing_cycle: billingCycle,
            current_period_start: periodStart,
            current_period_end: periodEnd,
          })
          .returning('id')
          .executeTakeFirstOrThrow();

        const invoiceNumber = await this.nextInvoiceNumber(trx);
        const amountInr =
          billingCycle === 'annual' ? plan.price_monthly_inr * 10 : plan.price_monthly_inr;

        await trx
          .insertInto('subscription_invoices')
          .values({
            tenant_id: tenantId,
            subscription_id: sub.id,
            invoice_number: invoiceNumber,
            plan_code: plan.code,
            plan_name: plan.name,
            amount_inr: amountInr,
            currency: 'INR',
            status: 'paid',
            payment_method: paymentMethod,
            payment_reference: makePaymentReference(paymentMethod),
          })
          .execute();

        await appendAuditEventInTx(trx, {
          tenantId,
          actorId: identity.id,
          actorRole: 'tenant_admin',
          action: 'tenant.subscribed',
          entityType: 'tenant_subscription',
          entityId: sub.id,
          payload: {
            tenantCode,
            planCode: plan.code,
            invoiceNumber,
            amountInr,
            paymentMethod,
          },
        });

        if (branding && plan.custom_branding_enabled) {
          await branding.brandingService.upsertBrandingInTx(
            trx,
            tenantId,
            branding.metadata,
            uploadedBranding,
          );
        }

        return {
          tenantCode,
          adminEmail,
          planCode: plan.code,
          invoiceNumber,
          logoUrl: uploadedBranding.logoKey
            ? `/api/v1/public/tenants/${encodeURIComponent(tenantCode)}/branding/logo`
            : null,
        };
      });
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        throw new ConflictException({
          code: 'E_CONFLICT',
          message: 'Organisation code or admin email is already registered.',
        });
      }
      throw err;
    }
  }

  async getBillingOverview(tenantId: string) {
    const availablePlans = await this.listPublicPlans();

    return withTenantContext(this.db, tenantId, async (trx) => {
      const sub = await trx
        .selectFrom('tenant_subscriptions as ts')
        .innerJoin('subscription_plans as sp', 'sp.id', 'ts.plan_id')
        .select([
          'ts.id as subscription_id',
          'ts.status',
          'ts.billing_cycle',
          'ts.current_period_start',
          'ts.current_period_end',
          'sp.id as plan_id',
          'sp.code as plan_code',
          'sp.name as plan_name',
          'sp.description as plan_description',
          'sp.price_monthly_inr',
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

      const activeFormsRes = await sql<{ count: string }>`
        SELECT count(*)::text AS count
        FROM form_definitions
        WHERE tenant_id = ${tenantId}::uuid AND status = 'active'
      `.execute(trx);
      const activeFormsCount = Number(activeFormsRes.rows[0]?.count ?? 0);

      const monthlySubsRes = await sql<{ count: string }>`
        SELECT count(*)::text AS count
        FROM submissions
        WHERE tenant_id = ${tenantId}::uuid
          AND created_at >= date_trunc('month', now())
      `.execute(trx);
      const monthlySubmissionsCount = Number(monthlySubsRes.rows[0]?.count ?? 0);

      const invoices = await trx
        .selectFrom('subscription_invoices')
        .select([
          'id',
          'invoice_number',
          'plan_code',
          'plan_name',
          'amount_inr',
          'currency',
          'status',
          'payment_method',
          'payment_reference',
          'issued_at',
        ])
        .where('tenant_id', '=', tenantId)
        .orderBy('issued_at', 'desc')
        .limit(20)
        .execute();

      const serviceRequests = await trx
        .selectFrom('service_requests')
        .select(['id', 'service_type', 'title', 'details', 'status', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .orderBy('created_at', 'desc')
        .limit(20)
        .execute();

      return {
        subscription: sub
          ? {
              id: sub.subscription_id,
              status: sub.status,
              billingCycle: sub.billing_cycle,
              currentPeriodStart: sub.current_period_start,
              currentPeriodEnd: sub.current_period_end,
            }
          : null,
        plan: sub
          ? {
              id: sub.plan_id,
              code: sub.plan_code,
              name: sub.plan_name,
              description: sub.plan_description,
              priceMonthlyInr: sub.price_monthly_inr,
              maxForms: sub.max_forms,
              maxSubmissionsPerMonth: sub.max_submissions_per_month,
              maxApprovalLevels: sub.max_approval_levels,
              customBrandingEnabled: sub.custom_branding_enabled,
              prioritySupport: sub.priority_support,
            }
          : null,
        usage: {
          activeFormsCount,
          monthlySubmissionsCount,
        },
        entitlements: {
          customBrandingEnabled: sub?.custom_branding_enabled ?? false,
          maxApprovalLevels: sub?.max_approval_levels ?? 2,
          prioritySupport: sub?.priority_support ?? false,
        },
        availablePlans,
        invoices: invoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoice_number,
          planCode: inv.plan_code,
          planName: inv.plan_name,
          amountInr: inv.amount_inr,
          currency: inv.currency,
          status: inv.status,
          paymentMethod: inv.payment_method,
          paymentReference: inv.payment_reference,
          issuedAt: inv.issued_at,
        })),
        serviceRequests: serviceRequests.map((sr) => ({
          id: sr.id,
          serviceType: sr.service_type,
          title: sr.title,
          details: sr.details,
          status: sr.status,
          createdAt: sr.created_at,
        })),
      };
    });
  }

  async changePlan(actor: AccessTokenClaims, input: ChangePlanInput) {
    const tenantId = actor.tenantId;
    const billingCycle: BillingCycle = input.billingCycle ?? 'monthly';

    const targetPlan = await this.db
      .selectFrom('subscription_plans')
      .selectAll()
      .where('code', '=', input.planCode)
      .where('is_active', '=', true)
      .executeTakeFirst();

    if (!targetPlan) {
      throw new NotFoundException({
        code: 'E_PLAN_NOT_FOUND',
        message: 'Selected subscription plan was not found.',
      });
    }

    const paymentMethod = this.resolvePaymentMethodOrThrow(
      targetPlan.price_monthly_inr,
      input.paymentMethod,
    );

    return withTenantContext(this.db, tenantId, async (trx) => {
      const now = new Date();
      const periodEnd = new Date(
        now.getTime() + (billingCycle === 'annual' ? 365 : 30) * 24 * 60 * 60 * 1000,
      );

      const currentSub = await trx
        .selectFrom('tenant_subscriptions')
        .select(['id', 'plan_id'])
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
            plan_id: targetPlan.id,
            status: 'active',
            billing_cycle: billingCycle,
            current_period_start: now,
            current_period_end: periodEnd,
            updated_at: now,
          })
          .where('id', '=', subscriptionId)
          .where('tenant_id', '=', tenantId)
          .execute();
      } else {
        const inserted = await trx
          .insertInto('tenant_subscriptions')
          .values({
            tenant_id: tenantId,
            plan_id: targetPlan.id,
            status: 'active',
            billing_cycle: billingCycle,
            current_period_start: now,
            current_period_end: periodEnd,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        subscriptionId = inserted.id;
      }

      const invoiceNumber = await this.nextInvoiceNumber(trx);
      const amountInr =
        billingCycle === 'annual'
          ? targetPlan.price_monthly_inr * 10
          : targetPlan.price_monthly_inr;

      const invoice = await trx
        .insertInto('subscription_invoices')
        .values({
          tenant_id: tenantId,
          subscription_id: subscriptionId,
          invoice_number: invoiceNumber,
          plan_code: targetPlan.code,
          plan_name: targetPlan.name,
          amount_inr: amountInr,
          currency: 'INR',
          status: 'paid',
          payment_method: paymentMethod,
          payment_reference: makePaymentReference(paymentMethod),
        })
        .returning([
          'id',
          'invoice_number',
          'plan_code',
          'plan_name',
          'amount_inr',
          'currency',
          'status',
          'payment_method',
          'payment_reference',
          'issued_at',
        ])
        .executeTakeFirstOrThrow();

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'billing.plan_changed',
        entityType: 'tenant_subscription',
        entityId: subscriptionId,
        payload: {
          planCode: targetPlan.code,
          invoiceNumber,
          amountInr,
          paymentMethod,
        },
      });

      return {
        planCode: targetPlan.code,
        planName: targetPlan.name,
        invoice: {
          id: invoice.id,
          invoiceNumber: invoice.invoice_number,
          planCode: invoice.plan_code,
          planName: invoice.plan_name,
          amountInr: invoice.amount_inr,
          currency: invoice.currency,
          status: invoice.status,
          paymentMethod: invoice.payment_method,
          paymentReference: invoice.payment_reference,
          issuedAt: invoice.issued_at,
        },
      };
    });
  }

  async listServiceRequests(tenantId: string) {
    return withTenantContext(this.db, tenantId, async (trx) => {
      const rows = await trx
        .selectFrom('service_requests')
        .select(['id', 'service_type', 'title', 'details', 'status', 'created_at'])
        .where('tenant_id', '=', tenantId)
        .orderBy('created_at', 'desc')
        .limit(50)
        .execute();

      return rows.map((sr) => ({
        id: sr.id,
        serviceType: sr.service_type,
        title: sr.title,
        details: sr.details,
        status: sr.status,
        createdAt: sr.created_at,
      }));
    });
  }

  async createServiceRequest(actor: AccessTokenClaims, input: CreateServiceRequestInput) {
    const tenantId = actor.tenantId;
    return withTenantContext(this.db, tenantId, async (trx) => {
      const row = await trx
        .insertInto('service_requests')
        .values({
          tenant_id: tenantId,
          requested_by_user_id: actor.sub,
          service_type: input.serviceType,
          title: input.title.trim(),
          details: input.details.trim(),
          status: 'submitted',
        })
        .returning(['id', 'service_type', 'title', 'details', 'status', 'created_at'])
        .executeTakeFirstOrThrow();

      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'billing.service_request_created',
        entityType: 'service_request',
        entityId: row.id,
        payload: {
          serviceType: row.service_type,
          title: row.title,
        },
      });

      return {
        id: row.id,
        serviceType: row.service_type,
        title: row.title,
        details: row.details,
        status: row.status,
        createdAt: row.created_at,
      };
    });
  }
}
