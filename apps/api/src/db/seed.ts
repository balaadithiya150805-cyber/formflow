import { Pool } from 'pg';
import { Argon2PasswordHasher } from '../platform/argon2-password-hasher';

/**
 * Local development seed script (fake demo tenants & accounts only).
 * Refuses to run when NODE_ENV === 'production'.
 */
async function seed(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run dev seed in production');
  }

  const url =
    process.env.DATABASE_ADMIN_URL ??
    process.env.DB_OWNER_URL ??
    'postgres://postgres:postgres@127.0.0.1:5433/formflow';

  const pool = new Pool({ connectionString: url });
  const hasher = new Argon2PasswordHasher({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const demoPasswordHash = await hasher.hash('DemoUser!2026');

  try {
    const tenants = [
      { code: 'alpha', name: 'Demo Department Alpha' },
      { code: 'beta', name: 'Demo Department Beta' },
    ];

    for (const t of tenants) {
      const tRes = await pool.query<{ id: string }>(
        `INSERT INTO tenants (code, name) VALUES ($1, $2)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [t.code, t.name],
      );
      const tenantId = tRes.rows[0]!.id;

      const dRes = await pool.query<{ id: string }>(
        `INSERT INTO departments (tenant_id, code, name) VALUES ($1, 'general', 'General Section')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [tenantId],
      );
      const deptId = dRes.rows[0]!.id;

      const desigRes = await pool.query<{ id: string; code: string }>(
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
        const idRes = await pool.query<{ id: string }>(
          `INSERT INTO identities (email, password_hash, display_name)
           VALUES ($1, $2, $3)
           ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
           RETURNING id`,
          [u.email, demoPasswordHash, u.name],
        );
        const identityId = idRes.rows[0]!.id;
        const desigId = u.desig ? (desigMap.get(u.desig) ?? null) : null;

        const existingMembership = await pool.query<{ id: string }>(
          `SELECT id FROM memberships WHERE tenant_id = $1 AND identity_id = $2 LIMIT 1`,
          [tenantId, identityId],
        );
        if (existingMembership.rows.length > 0) {
          await pool.query(
            `UPDATE memberships
             SET role = $1, department_id = $2, designation_id = $3
             WHERE id = $4`,
            [u.role, deptId, desigId, existingMembership.rows[0]!.id],
          );
        } else {
          await pool.query(
            `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id)
             VALUES ($1, $2, $3, $4, $5)`,
            [tenantId, identityId, u.role, deptId, desigId],
          );
        }
      }

      // Remove legacy government-specific designations after reassigning memberships
      await pool.query(
        `DELETE FROM designations
         WHERE tenant_id = $1 AND code IN ('CLERK', 'TAHSILDAR')`,
        [tenantId],
      );
    }

    console.log('Dev seed complete (tenants: alpha, beta; password: DemoUser!2026)');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
