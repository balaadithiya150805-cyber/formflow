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
           ($1, 'CLERK', 'Section Clerk'),
           ($1, 'TAHSILDAR', 'Reviewing Officer')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, code`,
        [tenantId],
      );
      const desigMap = new Map(desigRes.rows.map((r) => [r.code, r.id]));

      const users = [
        { email: `admin@${t.code}.gov.example`, name: `${t.code} Admin`, role: 'tenant_admin', desig: null },
        { email: `clerk@${t.code}.gov.example`, name: `${t.code} Clerk (L1)`, role: 'officer', desig: 'CLERK' },
        { email: `tahsildar@${t.code}.gov.example`, name: `${t.code} Tahsildar (L2)`, role: 'officer', desig: 'TAHSILDAR' },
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

        await pool.query(
          `INSERT INTO memberships (tenant_id, identity_id, role, department_id, designation_id)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [tenantId, identityId, u.role, deptId, desigId],
        );
      }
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
