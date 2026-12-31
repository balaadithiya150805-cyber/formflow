import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AUTH_TOKENS } from '../src/auth/auth.controller';
import { BrandingController } from '../src/branding/branding.controller';
import {
  detectBrandingImageMime,
  validateBrandingFile,
  BrandingService,
} from '../src/branding/branding.service';
import { Test } from '@nestjs/testing';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const VALID_WEBP = Buffer.from('RIFF\x00\x00\x00\x00WEBP\x00\x00\x00\x00', 'binary');
const FAKE_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');

describe('Tenant Branding validation & RBAC', () => {
  it('detects valid PNG, JPEG, and WebP magic bytes and rejects SVG/spoofed files', () => {
    expect(detectBrandingImageMime(VALID_PNG)).toBe('image/png');
    expect(detectBrandingImageMime(VALID_JPEG)).toBe('image/jpeg');
    expect(detectBrandingImageMime(VALID_WEBP)).toBe('image/webp');
    expect(detectBrandingImageMime(FAKE_SVG)).toBeNull();
    expect(detectBrandingImageMime(Buffer.from('%PDF-1.7'))).toBeNull();
  });

  it('rejects SVG MIME type and spoofed PNG content in validateBrandingFile', () => {
    expect(() =>
      validateBrandingFile(
        { buffer: FAKE_SVG, mimetype: 'image/svg+xml', originalname: 'bad.svg', size: FAKE_SVG.length },
        'logo',
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      validateBrandingFile(
        { buffer: FAKE_SVG, mimetype: 'image/png', originalname: 'spoof.png', size: FAKE_SVG.length },
        'logo',
      ),
    ).toThrow(BadRequestException);

    expect(
      validateBrandingFile(
        { buffer: VALID_PNG, mimetype: 'image/png', originalname: 'logo.png', size: VALID_PNG.length },
        'logo',
      ),
    ).toBe('image/png');
  });

  it('blocks Starter plan from updating custom branding with 403 PLAN_LIMIT_EXCEEDED', async () => {
    const mockDb = {
      transaction: jest.fn(() => ({
        execute: async (fn: (trx: unknown) => Promise<unknown>) =>
          fn({
            executeQuery: async () => ({ rows: [] }),
            selectFrom: () => ({
              innerJoin: function () { return this; },
              select: function () { return this; },
              where: function () { return this; },
              limit: function () { return this; },
              executeTakeFirst: async () => ({
                subscription_id: 'sub-1',
                plan_id: 'plan-starter',
                plan_code: 'starter',
                plan_name: 'Starter',
                max_forms: 3,
                max_submissions_per_month: 200,
                max_approval_levels: 2,
                custom_branding_enabled: false,
                priority_support: false,
              }),
            }),
          }),
      })),
    };

    const service = new BrandingService(mockDb as never, {} as never);
    await expect(
      service.updateTenantBranding(
        {
          sub: 'u1',
          tenantId: '11111111-1111-1111-1111-111111111111',
          role: 'tenant_admin',
          membershipId: 'm1',
        },
        { tagline: 'Blocked on starter' },
        {},
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('enforces tenant_admin RBAC on PUT /api/v1/branding', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BrandingController],
      providers: [
        { provide: BrandingService, useValue: { updateTenantBranding: jest.fn() } },
        { provide: AUTH_TOKENS.JWT, useValue: { verifyAccessToken: jest.fn() } },
      ],
    }).compile();

    const guards = Reflect.getMetadata(
      '__guards__',
      BrandingController.prototype.updateBranding,
    ) as Array<new () => { canActivate: (ctx: unknown) => boolean }>;
    const roleGuard = new guards[1]!();

    for (const role of ['applicant', 'officer'] as const) {
      const ctx = {
        switchToHttp: () => ({
          getRequest: () => ({ user: { sub: 'u1', tenantId: 't1', role } }),
        }),
      };
      expect(() => roleGuard.canActivate(ctx)).toThrow(ForbiddenException);
    }

    const okCtx = {
      switchToHttp: () => ({
        getRequest: () => ({ user: { sub: 'u1', tenantId: 't1', role: 'tenant_admin' } }),
      }),
    };
    expect(roleGuard.canActivate(okCtx)).toBe(true);
    await moduleRef.close();
  });
});
