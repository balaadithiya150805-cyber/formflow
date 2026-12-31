import { Argon2PasswordHasher } from '../platform/argon2-password-hasher';
import { createPgPool, getAdminDbUrl } from './pg-pool';

/**
 * Local development / staging demo seed script (fake demo tenants & accounts only).
 * Refuses to run when NODE_ENV === 'production' unless RUN_SEED_ON_BOOT === 'true'.
 *
 * Sets transaction-local RLS context (`app.is_super_admin = 'true'` and
 * `app.current_tenant_id`) so it runs cleanly under non-superuser / NOBYPASSRLS
 * database users such as Render Managed PostgreSQL.
 */
async function seed(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.RUN_SEED_ON_BOOT !== 'true') {
    throw new Error('Refusing to run dev seed in production without RUN_SEED_ON_BOOT=true');
  }

  const url = getAdminDbUrl();
  const pool = createPgPool(url);
  const hasher = new Argon2PasswordHasher({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const demoPasswordHash = await hasher.hash('DemoUser!2026');

  try {
    const plans = [
      {
        code: 'starter',
        name: 'Starter',
        description: 'For small teams digitizing their first approval workflows.',
        price_monthly_inr: 0,
        max_forms: 3,
        max_submissions_per_month: 200,
        max_approval_levels: 2,
        custom_branding_enabled: false,
        priority_support: false,
      },
      {
        code: 'growth',
        name: 'Growth',
        description: 'For growing organisations running multiple departments and custom branding.',
        price_monthly_inr: 2999,
        max_forms: 25,
        max_submissions_per_month: 5000,
        max_approval_levels: 5,
        custom_branding_enabled: true,
        priority_support: false,
      },
      {
        code: 'enterprise',
        name: 'Enterprise',
        description: 'Unlimited forms and submissions with dedicated priority support.',
        price_monthly_inr: 9999,
        max_forms: -1,
        max_submissions_per_month: -1,
        max_approval_levels: 5,
        custom_branding_enabled: true,
        priority_support: true,
      },
    ];

    const planIdMap = new Map<string, string>();
    for (const p of plans) {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO subscription_plans (
           code, name, description, price_monthly_inr,
           max_forms, max_submissions_per_month, max_approval_levels,
           custom_branding_enabled, priority_support, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           price_monthly_inr = EXCLUDED.price_monthly_inr,
           max_forms = EXCLUDED.max_forms,
           max_submissions_per_month = EXCLUDED.max_submissions_per_month,
           max_approval_levels = EXCLUDED.max_approval_levels,
           custom_branding_enabled = EXCLUDED.custom_branding_enabled,
           priority_support = EXCLUDED.priority_support,
           is_active = true
         RETURNING id`,
        [
          p.code,
          p.name,
          p.description,
          p.price_monthly_inr,
          p.max_forms,
          p.max_submissions_per_month,
          p.max_approval_levels,
          p.custom_branding_enabled,
          p.priority_support,
        ],
      );
      planIdMap.set(p.code, pRes.rows[0]!.id);
    }

    const tenants = [
      { code: 'alpha', name: 'Demo Department Alpha', planCode: 'enterprise' },
      { code: 'beta', name: 'Demo Department Beta', planCode: 'growth' },
    ];

    for (const t of tenants) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT set_config('app.is_super_admin', 'true', true)`);

        const tRes = await client.query<{ id: string }>(
          `INSERT INTO tenants (code, name) VALUES ($1, $2)
           ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id`,
          [t.code, t.name],
        );
        const tenantId = tRes.rows[0]!.id;

        await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);

        const dRes = await client.query<{ id: string }>(
          `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'general', 'General Section')
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id`,
          [tenantId],
        );
        const deptId = dRes.rows[0]!.id;

        const desigRes = await client.query<{ id: string; code: string }>(
          `INSERT INTO designations (tenant_id, code, name) VALUES
             ($1, 'L1_OFFICER', 'L1 Officer'),
             ($1, 'L2_OFFICER', 'L2 Officer'),
             ($1, 'L3_OFFICER', 'L3 Officer'),
             ($1, 'L4_OFFICER', 'L4 Officer'),
             ($1, 'L5_OFFICER', 'L5 Officer')
           ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id, code`,
          [tenantId],
        );
        const desigMap = new Map(desigRes.rows.map((r) => [r.code, r.id]));

        const users = [
          { email: `admin@${t.code}.gov.example`, name: `${t.code} Admin`, role: 'tenant_admin', desig: null },
          { email: `clerk@${t.code}.gov.example`, name: `${t.code} L1 Officer`, role: 'officer', desig: 'L1_OFFICER' },
          { email: `tahsildar@${t.code}.gov.example`, name: `${t.code} L2 Officer`, role: 'officer', desig: 'L2_OFFICER' },
          { email: `l3@${t.code}.gov.example`, name: `${t.code} L3 Officer`, role: 'officer', desig: 'L3_OFFICER' },
          { email: `l4@${t.code}.gov.example`, name: `${t.code} L4 Officer`, role: 'officer', desig: 'L4_OFFICER' },
          { email: `l5@${t.code}.gov.example`, name: `${t.code} L5 Officer`, role: 'officer', desig: 'L5_OFFICER' },
          { email: `applicant@${t.code}.gov.example`, name: `${t.code} Applicant`, role: 'applicant', desig: null },
        ];

        for (const u of users) {
          const idRes = await client.query<{ id: string }>(
            `INSERT INTO identities (email, password_hash, display_name)
             VALUES ($1, $2, $3)
             ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
             RETURNING id`,
            [u.email, demoPasswordHash, u.name],
          );
          const identityId = idRes.rows[0]!.id;
          const desigId = u.desig ? (desigMap.get(u.desig) ?? null) : null;

          const existingMembership = await client.query<{ id: string }>(
            `SELECT id FROM memberships WHERE tenant_id = $1 AND identity_id = $2 LIMIT 1`,
            [tenantId, identityId],
          );
          if (existingMembership.rows.length > 0) {
            await client.query(
              `UPDATE memberships
               SET role = $1, department_id = $2, designation_id = $3
               WHERE id = $4`,
              [u.role, deptId, desigId, existingMembership.rows[0]!.id],
            );
          } else {
            await client.query(
              `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [tenantId, identityId, u.role, deptId, desigId],
            );
          }
        }

        // Remove legacy government-specific designations after reassigning memberships
        await client.query(
          `DELETE FROM designations
           WHERE tenant_id = $1 AND code IN ('CLERK', 'TAHSILDAR')`,
          [tenantId],
        );

        // Assign seeded subscription plan and initial invoice idempotently
        const planMeta = plans.find((p) => p.code === t.planCode)!;
        const planId = planIdMap.get(t.planCode)!;
        const existingSub = await client.query<{ id: string }>(
          `SELECT id FROM tenant_subscriptions
           WHERE tenant_id = $1 AND status IN ('active', 'trialing')
           LIMIT 1`,
          [tenantId],
        );
        let subId: string;
        if (existingSub.rows.length > 0) {
          subId = existingSub.rows[0]!.id;
          await client.query(
            `UPDATE tenant_subscriptions
             SET plan_id = $1, updated_at = now()
             WHERE id = $2`,
            [planId, subId],
          );
        } else {
          const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
          const insSub = await client.query<{ id: string }>(
            `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, billing_cycle, current_period_end)
             VALUES ($1, $2, 'active', 'monthly', $3)
             RETURNING id`,
            [tenantId, planId, periodEnd.toISOString()],
          );
          subId = insSub.rows[0]!.id;
        }

        const existingInv = await client.query<{ id: string }>(
          `SELECT id FROM subscription_invoices
           WHERE tenant_id = $1 AND subscription_id = $2
           LIMIT 1`,
          [tenantId, subId],
        );
        if (existingInv.rows.length === 0) {
          const year = new Date().getUTCFullYear();
          const seqRes = await client.query<{ nextval: string }>(
            `SELECT nextval('invoice_number_seq')::text AS nextval`,
          );
          const invoiceNo = `FF-${year}-${seqRes.rows[0]!.nextval.padStart(4, '0')}`;
          await client.query(
            `INSERT INTO subscription_invoices (
               tenant_id, subscription_id, invoice_number, plan_code, plan_name,
               amount_inr, currency, status, payment_method, payment_reference
             )
             VALUES ($1, $2, $3, $4, $5, $6, 'INR', 'paid', $7, $8)`,
            [
              tenantId,
              subId,
              invoiceNo,
              planMeta.code,
              planMeta.name,
              planMeta.price_monthly_inr,
              planMeta.price_monthly_inr === 0 ? 'free_tier' : 'simulated_upi',
              `SEED-${t.code.toUpperCase()}-${year}`,
            ],
          );
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    // Seed platform tenant and super_admin account (idempotent, RLS-safe)
    const platformClient = await pool.connect();
    try {
      await platformClient.query('BEGIN');
      await platformClient.query(`SELECT set_config('app.is_super_admin', 'true', true)`);

      const platformTenantRes = await platformClient.query<{ id: string }>(
        `INSERT INTO tenants (code, name, status) VALUES ('platform', 'FormFlow Platform', 'active')
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, status = 'active'
         RETURNING id`,
      );
      const platformTenantId = platformTenantRes.rows[0]!.id;

      await platformClient.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [
        platformTenantId,
      ]);

      const platformDeptRes = await platformClient.query<{ id: string }>(
        `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'platform_ops', 'Platform Operations')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [platformTenantId],
      );
      const platformDeptId = platformDeptRes.rows[0]!.id;

      const superAdminIdentityRes = await platformClient.query<{ id: string }>(
        `INSERT INTO identities (email, password_hash, display_name)
         VALUES ('superadmin@formflow.io', $1, 'Platform Super Admin')
         ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
         RETURNING id`,
        [demoPasswordHash],
      );
      const superAdminIdentityId = superAdminIdentityRes.rows[0]!.id;

      const existingSuperMembership = await platformClient.query<{ id: string }>(
        `SELECT id FROM memberships WHERE tenant_id = $1 AND identity_id = $2 LIMIT 1`,
        [platformTenantId, superAdminIdentityId],
      );
      if (existingSuperMembership.rows.length > 0) {
        await platformClient.query(
          `UPDATE memberships
           SET role = 'super_admin', department_id = $1, designation_id = NULL, status = 'active'
           WHERE id = $2`,
          [platformDeptId, existingSuperMembership.rows[0]!.id],
        );
      } else {
        await platformClient.query(
          `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id, status)
           VALUES ($1, $2, 'super_admin', $3, NULL, 'active')`,
          [platformTenantId, superAdminIdentityId, platformDeptId],
        );
      }

      await platformClient.query('COMMIT');
    } catch (err) {
      await platformClient.query('ROLLBACK');
      throw err;
    } finally {
      platformClient.release();
    }

    console.log('Dev seed complete (tenants: platform, alpha, beta; password: DemoUser!2026)');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
