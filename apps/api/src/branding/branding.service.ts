import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import { MinioStorageService } from '../attachments/minio-storage.service';
import { AUTH_TOKENS } from '../auth/auth.controller';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { getActiveTenantPlanInTx } from '../billing/quota.helper';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';

export type BrandingImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
export type BrandingAssetKind = 'logo' | 'banner' | 'login-cover';

export const BRANDING_MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const BRANDING_MAX_BANNER_BYTES = 5 * 1024 * 1024;
export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export interface UploadedFileLike {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface BrandingFilesInput {
  logo?: UploadedFileLike;
  banner?: UploadedFileLike;
  loginCover?: UploadedFileLike;
}

export interface BrandingMetadataInput {
  displayName?: string | null;
  tagline?: string | null;
  primaryColor?: string;
  footerText?: string | null;
  removeLogo?: boolean;
  removeBanner?: boolean;
  removeLoginCover?: boolean;
}

export interface PublicBrandingDto {
  tenantCode: string;
  orgName: string;
  displayName: string;
  tagline: string | null;
  primaryColor: string;
  footerText: string | null;
  customBrandingEnabled: boolean;
  logoUrl: string | null;
  bannerUrl: string | null;
  loginCoverUrl: string | null;
}

/**
 * Strictly detects PNG, JPEG, or WebP via magic bytes (rejects SVG, PDF, HTML, etc.).
 */
export function detectBrandingImageMime(buf: Buffer): BrandingImageMime | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function extFromMime(mime: BrandingImageMime): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpg';
  return 'webp';
}

export function validateBrandingFile(
  file: UploadedFileLike,
  kind: BrandingAssetKind,
): BrandingImageMime {
  if (!file.buffer || file.buffer.length === 0) {
    throw new BadRequestException({
      code: 'E_EMPTY_FILE',
      message: `Uploaded ${kind} file is empty.`,
    });
  }
  const maxBytes = kind === 'logo' ? BRANDING_MAX_LOGO_BYTES : BRANDING_MAX_BANNER_BYTES;
  if (file.buffer.length > maxBytes) {
    const maxMb = kind === 'logo' ? 2 : 5;
    throw new BadRequestException({
      code: 'E_FILE_TOO_LARGE',
      message: `${kind} exceeds maximum ${maxMb} MB size limit.`,
    });
  }
  const allowedMimes: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/webp']);
  if (!allowedMimes.has(file.mimetype)) {
    throw new BadRequestException({
      code: 'E_INVALID_IMAGE_TYPE',
      message: `Only PNG, JPEG, and WebP images are allowed for ${kind}. SVG is not permitted.`,
    });
  }
  const detected = detectBrandingImageMime(file.buffer);
  if (!detected) {
    throw new BadRequestException({
      code: 'E_INVALID_IMAGE_MAGIC',
      message: `Uploaded ${kind} content does not match a valid PNG, JPEG, or WebP image.`,
    });
  }
  return detected;
}

interface PublicBrandingRow {
  tenant_id: string;
  tenant_code: string;
  org_name: string;
  display_name: string | null;
  tagline: string | null;
  primary_color: string;
  footer_text: string | null;
  custom_branding_enabled: boolean;
  logo_object_key: string | null;
  logo_mime_type: string | null;
  banner_object_key: string | null;
  banner_mime_type: string | null;
  login_cover_object_key: string | null;
  login_cover_mime_type: string | null;
}

@Injectable()
export class BrandingService {
  constructor(
    @Inject(AUTH_TOKENS.DB) private readonly db: Kysely<Database>,
    private readonly storage: MinioStorageService,
  ) {}

  private toPublicDto(row: PublicBrandingRow): PublicBrandingDto {
    const code = encodeURIComponent(row.tenant_code);
    return {
      tenantCode: row.tenant_code,
      orgName: row.org_name,
      displayName: row.display_name?.trim() || row.org_name,
      tagline: row.tagline ?? null,
      primaryColor: HEX_COLOR_RE.test(row.primary_color) ? row.primary_color : '#5B3FD6',
      footerText: row.footer_text ?? null,
      customBrandingEnabled: Boolean(row.custom_branding_enabled),
      logoUrl: row.logo_object_key ? `/api/v1/public/tenants/${code}/branding/logo` : null,
      bannerUrl: row.banner_object_key ? `/api/v1/public/tenants/${code}/branding/banner` : null,
      loginCoverUrl: row.login_cover_object_key
        ? `/api/v1/public/tenants/${code}/branding/login-cover`
        : null,
    };
  }

  private async lookupPublicRow(tenantCode: string): Promise<PublicBrandingRow | null> {
    const res = await sql<PublicBrandingRow>`
      SELECT * FROM public.get_public_tenant_branding(${tenantCode.trim().toLowerCase()})
    `.execute(this.db);
    return res.rows[0] ?? null;
  }

  async getPublicBranding(tenantCode: string): Promise<PublicBrandingDto | null> {
    const row = await this.lookupPublicRow(tenantCode);
    if (!row) return null;
    return this.toPublicDto(row);
  }

  async getPublicBrandingAsset(
    tenantCode: string,
    asset: BrandingAssetKind,
  ): Promise<{ body: Buffer; contentType: string } | null> {
    const row = await this.lookupPublicRow(tenantCode);
    if (!row) return null;

    const key =
      asset === 'logo'
        ? row.logo_object_key
        : asset === 'banner'
          ? row.banner_object_key
          : row.login_cover_object_key;
    const mime =
      asset === 'logo'
        ? row.logo_mime_type
        : asset === 'banner'
          ? row.banner_mime_type
          : row.login_cover_mime_type;

    if (!key) return null;
    const obj = await this.storage.getObject(key);
    return { body: obj.body, contentType: mime || obj.contentType };
  }

  async getCurrentTenantBranding(tenantId: string): Promise<PublicBrandingDto | null> {
    return withTenantContext(this.db, tenantId, async (trx) => {
      const tenant = await trx
        .selectFrom('tenants')
        .select(['code', 'name'])
        .where('id', '=', tenantId)
        .executeTakeFirst();
      if (!tenant) return null;

      const plan = await getActiveTenantPlanInTx(trx, tenantId);
      const row = await trx
        .selectFrom('tenant_branding')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .executeTakeFirst();

      const code = encodeURIComponent(tenant.code);
      return {
        tenantCode: tenant.code,
        orgName: tenant.name,
        displayName: row?.display_name?.trim() || tenant.name,
        tagline: row?.tagline ?? null,
        primaryColor: row?.primary_color && HEX_COLOR_RE.test(row.primary_color)
          ? row.primary_color
          : '#5B3FD6',
        footerText: row?.footer_text ?? null,
        customBrandingEnabled: plan?.customBrandingEnabled ?? false,
        logoUrl: row?.logo_object_key ? `/api/v1/public/tenants/${code}/branding/logo` : null,
        bannerUrl: row?.banner_object_key
          ? `/api/v1/public/tenants/${code}/branding/banner`
          : null,
        loginCoverUrl: row?.login_cover_object_key
          ? `/api/v1/public/tenants/${code}/branding/login-cover`
          : null,
      };
    });
  }

  async uploadBrandingFiles(
    tenantId: string,
    files: BrandingFilesInput,
  ): Promise<{
    logoKey?: string;
    logoMime?: BrandingImageMime;
    bannerKey?: string;
    bannerMime?: BrandingImageMime;
    loginCoverKey?: string;
    loginCoverMime?: BrandingImageMime;
  }> {
    const out: {
      logoKey?: string;
      logoMime?: BrandingImageMime;
      bannerKey?: string;
      bannerMime?: BrandingImageMime;
      loginCoverKey?: string;
      loginCoverMime?: BrandingImageMime;
    } = {};

    if (files.logo) {
      const mime = validateBrandingFile(files.logo, 'logo');
      const key = `branding/${tenantId}/logo.${extFromMime(mime)}`;
      await this.storage.putObject(key, files.logo.buffer, mime);
      out.logoKey = key;
      out.logoMime = mime;
    }
    if (files.banner) {
      const mime = validateBrandingFile(files.banner, 'banner');
      const key = `branding/${tenantId}/banner.${extFromMime(mime)}`;
      await this.storage.putObject(key, files.banner.buffer, mime);
      out.bannerKey = key;
      out.bannerMime = mime;
    }
    if (files.loginCover) {
      const mime = validateBrandingFile(files.loginCover, 'login-cover');
      const key = `branding/${tenantId}/login-cover.${extFromMime(mime)}`;
      await this.storage.putObject(key, files.loginCover.buffer, mime);
      out.loginCoverKey = key;
      out.loginCoverMime = mime;
    }
    return out;
  }

  async upsertBrandingInTx(
    trx: Transaction<Database>,
    tenantId: string,
    metadata: BrandingMetadataInput,
    uploaded: {
      logoKey?: string;
      logoMime?: BrandingImageMime;
      bannerKey?: string;
      bannerMime?: BrandingImageMime;
      loginCoverKey?: string;
      loginCoverMime?: BrandingImageMime;
    },
  ): Promise<void> {
    if (metadata.primaryColor && !HEX_COLOR_RE.test(metadata.primaryColor)) {
      throw new BadRequestException({
        code: 'E_INVALID_COLOR',
        message: 'Primary color must be a valid 6-digit hex code (e.g., #5B3FD6).',
      });
    }

    const existing = await trx
      .selectFrom('tenant_branding')
      .selectAll()
      .where('tenant_id', '=', tenantId)
      .executeTakeFirst();

    const nextLogoKey = uploaded.logoKey ?? (metadata.removeLogo ? null : existing?.logo_object_key ?? null);
    const nextLogoMime = uploaded.logoMime ?? (metadata.removeLogo ? null : existing?.logo_mime_type ?? null);
    const nextBannerKey =
      uploaded.bannerKey ?? (metadata.removeBanner ? null : existing?.banner_object_key ?? null);
    const nextBannerMime =
      uploaded.bannerMime ?? (metadata.removeBanner ? null : existing?.banner_mime_type ?? null);
    const nextCoverKey =
      uploaded.loginCoverKey ??
      (metadata.removeLoginCover ? null : existing?.login_cover_object_key ?? null);
    const nextCoverMime =
      uploaded.loginCoverMime ??
      (metadata.removeLoginCover ? null : existing?.login_cover_mime_type ?? null);

    const payload = {
      display_name:
        metadata.displayName !== undefined
          ? metadata.displayName?.trim() || null
          : existing?.display_name ?? null,
      tagline:
        metadata.tagline !== undefined
          ? metadata.tagline?.trim() || null
          : existing?.tagline ?? null,
      primary_color: metadata.primaryColor ?? existing?.primary_color ?? '#5B3FD6',
      footer_text:
        metadata.footerText !== undefined
          ? metadata.footerText?.trim() || null
          : existing?.footer_text ?? null,
      logo_object_key: nextLogoKey,
      logo_mime_type: nextLogoMime,
      banner_object_key: nextBannerKey,
      banner_mime_type: nextBannerMime,
      login_cover_object_key: nextCoverKey,
      login_cover_mime_type: nextCoverMime,
      updated_at: new Date(),
    };

    if (existing) {
      await trx
        .updateTable('tenant_branding')
        .set(payload)
        .where('tenant_id', '=', tenantId)
        .execute();
    } else {
      await trx
        .insertInto('tenant_branding')
        .values({
          tenant_id: tenantId,
          ...payload,
        })
        .execute();
    }
  }

  async updateTenantBranding(
    actor: AccessTokenClaims,
    metadata: BrandingMetadataInput,
    files: BrandingFilesInput,
  ): Promise<PublicBrandingDto> {
    const tenantId = actor.tenantId;

    // Gate custom branding strictly on active subscription plan entitlement
    await withTenantContext(this.db, tenantId, async (trx) => {
      const plan = await getActiveTenantPlanInTx(trx, tenantId);
      if (plan && !plan.customBrandingEnabled) {
        throw new ForbiddenException({
          code: 'PLAN_LIMIT_EXCEEDED',
          limitType: 'custom_branding',
          message: `Your ${plan.planName} plan does not include custom branding. Upgrade to Growth or Enterprise to customize your logo, banner, and theme.`,
        });
      }
    });

    if (metadata.primaryColor && !HEX_COLOR_RE.test(metadata.primaryColor)) {
      throw new BadRequestException({
        code: 'E_INVALID_COLOR',
        message: 'Primary color must be a valid 6-digit hex code (e.g., #5B3FD6).',
      });
    }

    const uploaded = await this.uploadBrandingFiles(tenantId, files);

    await withTenantContext(this.db, tenantId, async (trx) => {
      await this.upsertBrandingInTx(trx, tenantId, metadata, uploaded);
      await appendAuditEventInTx(trx, {
        tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'branding.updated',
        entityType: 'tenant_branding',
        entityId: tenantId,
        payload: {
          updatedLogo: Boolean(uploaded.logoKey),
          updatedBanner: Boolean(uploaded.bannerKey),
          updatedLoginCover: Boolean(uploaded.loginCoverKey),
          primaryColor: metadata.primaryColor ?? null,
        },
      });
    });

    const updated = await this.getCurrentTenantBranding(tenantId);
    if (!updated) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Tenant not found' });
    }
    return updated;
  }
}
