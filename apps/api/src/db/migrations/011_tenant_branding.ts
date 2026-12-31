import { sql, type Kysely } from 'kysely';
import { safeRoleSql } from '../migration-helpers';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS tenant_branding (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id),
      display_name text,
      tagline text,
      primary_color text NOT NULL DEFAULT '#5B3FD6',
      footer_text text,
      logo_object_key text,
      logo_mime_type text,
      banner_object_key text,
      banner_mime_type text,
      login_cover_object_key text,
      login_cover_mime_type text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`ALTER TABLE tenant_branding ENABLE ROW LEVEL SECURITY`.execute(db);
  await sql`ALTER TABLE tenant_branding FORCE ROW LEVEL SECURITY`.execute(db);

  await sql`DROP POLICY IF EXISTS tenant_isolation ON tenant_branding`.execute(db);
  await sql`
    CREATE POLICY tenant_isolation ON tenant_branding
      USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  `.execute(db);

  await sql`DROP POLICY IF EXISTS super_admin_access ON tenant_branding`.execute(db);
  await sql`
    CREATE POLICY super_admin_access ON tenant_branding
      AS PERMISSIVE FOR ALL
      USING (current_setting('app.is_super_admin', true) = 'true')
      WITH CHECK (current_setting('app.is_super_admin', true) = 'true')
  `.execute(db);

  // SECURITY DEFINER function for safe public branding lookup of an active tenant by code.
  // Exposes zero PII and zero cross-tenant listing capability.
  await sql`
    CREATE OR REPLACE FUNCTION public.get_public_tenant_branding(p_tenant_code text)
    RETURNS TABLE (
      tenant_id uuid,
      tenant_code varchar(32),
      org_name varchar(120),
      display_name text,
      tagline text,
      primary_color text,
      footer_text text,
      custom_branding_enabled boolean,
      logo_object_key text,
      logo_mime_type text,
      banner_object_key text,
      banner_mime_type text,
      login_cover_object_key text,
      login_cover_mime_type text
    )
    LANGUAGE sql
    SECURITY DEFINER
    SET search_path = public
    AS $$
      SELECT
        t.id AS tenant_id,
        t.code AS tenant_code,
        t.name AS org_name,
        tb.display_name,
        tb.tagline,
        COALESCE(tb.primary_color, '#5B3FD6') AS primary_color,
        tb.footer_text,
        COALESCE(sp.custom_branding_enabled, false) AS custom_branding_enabled,
        tb.logo_object_key,
        tb.logo_mime_type,
        tb.banner_object_key,
        tb.banner_mime_type,
        tb.login_cover_object_key,
        tb.login_cover_mime_type
      FROM tenants t
      LEFT JOIN tenant_branding tb ON tb.tenant_id = t.id
      LEFT JOIN tenant_subscriptions ts
        ON ts.tenant_id = t.id AND ts.status IN ('active', 'trialing')
      LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
      WHERE t.code = lower(p_tenant_code)
        AND t.status = 'active'
      LIMIT 1;
    $$;
  `.execute(db);

  await safeRoleSql(db, 'GRANT SELECT, INSERT, UPDATE ON tenant_branding TO formflow_app');
  await safeRoleSql(db, 'GRANT EXECUTE ON FUNCTION public.get_public_tenant_branding(text) TO formflow_app');
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP FUNCTION IF EXISTS public.get_public_tenant_branding(text)`.execute(db);
  await sql`DROP TABLE IF EXISTS tenant_branding`.execute(db);
}
