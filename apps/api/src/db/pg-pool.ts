import { Pool, type PoolConfig } from 'pg';

export function shouldUseSsl(connectionString: string): boolean {
  if (process.env.DATABASE_SSL === 'true') return true;
  if (process.env.DATABASE_SSL === 'false') return false;
  const lower = connectionString.toLowerCase();
  if (lower.includes('127.0.0.1') || lower.includes('localhost')) return false;
  return (
    lower.includes('sslmode=require') ||
    lower.includes('render.com') ||
    lower.includes('neon.tech') ||
    lower.includes('supabase.co')
  );
}

export function createPgPool(connectionString: string): Pool {
  const cfg: PoolConfig = { connectionString };
  if (shouldUseSsl(connectionString)) {
    cfg.ssl = { rejectUnauthorized: false };
  }
  return new Pool(cfg);
}

export function getAppDbUrl(): string {
  return (
    process.env.DB_APP_URL ??
    process.env.DATABASE_URL ??
    'postgres://formflow_app:dev_app_pw@127.0.0.1:5433/formflow'
  );
}

export function getDdlDbUrl(): string {
  return (
    process.env.DB_DDL_URL ??
    process.env.DATABASE_ADMIN_URL ??
    process.env.DB_OWNER_URL ??
    process.env.DATABASE_URL ??
    'postgres://formflow_ddl:dev_ddl_pw@127.0.0.1:5433/formflow'
  );
}

export function getAdminDbUrl(): string {
  return (
    process.env.DATABASE_ADMIN_URL ??
    process.env.DB_OWNER_URL ??
    process.env.DATABASE_URL ??
    'postgres://postgres:postgres@127.0.0.1:5433/formflow'
  );
}
