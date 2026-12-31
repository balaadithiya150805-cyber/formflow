import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { authorizeAction } from '../src/auth/rbac.policy';
import { AuthController, AUTH_TOKENS } from '../src/auth/auth.controller';
import { SuperAdminController } from '../src/super-admin/super-admin.controller';
import { SuperAdminService } from '../src/super-admin/super-admin.service';

describe('Super Admin RBAC & suspended-tenant enforcement', () => {
  it('allows platform:manage strictly for super_admin', () => {
    expect(authorizeAction({ actorId: 'u1', role: 'super_admin' }, 'platform:manage')).toBe(true);
    expect(authorizeAction({ actorId: 'u2', role: 'tenant_admin' }, 'platform:manage')).toBe(false);
    expect(authorizeAction({ actorId: 'u3', role: 'officer' }, 'platform:manage')).toBe(false);
    expect(authorizeAction({ actorId: 'u4', role: 'applicant' }, 'platform:manage')).toBe(false);
    expect(authorizeAction({ actorId: 'u5', role: 'platform_admin' }, 'platform:manage')).toBe(false);
  });

  it('guards SuperAdminController with 403 for non-super_admin roles', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SuperAdminController],
      providers: [
        { provide: SuperAdminService, useValue: { getOverview: jest.fn() } },
        { provide: AUTH_TOKENS.JWT, useValue: { verifyAccessToken: jest.fn() } },
      ],
    }).compile();

    const guards = Reflect.getMetadata('__guards__', SuperAdminController) as Array<new () => { canActivate: (ctx: unknown) => boolean }>;
    expect(guards.length).toBeGreaterThanOrEqual(2);
    const roleGuard = new guards[1]!();

    for (const role of ['tenant_admin', 'officer', 'applicant'] as const) {
      const ctx = {
        switchToHttp: () => ({
          getRequest: () => ({ user: { sub: 'u1', tenantId: 't1', role } }),
        }),
      };
      expect(() => roleGuard.canActivate(ctx)).toThrow(ForbiddenException);
    }

    const okCtx = {
      switchToHttp: () => ({
        getRequest: () => ({ user: { sub: 'u1', tenantId: 't1', role: 'super_admin' } }),
      }),
    };
    expect(roleGuard.canActivate(okCtx)).toBe(true);
    await moduleRef.close();
  });

  it('rejects login with 403 Forbidden when tenant is suspended for non-super_admin', async () => {
    const mockDb = {
      selectFrom: jest.fn((table: string) => ({
        selectAll: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        executeTakeFirst: jest.fn().mockImplementation(async () => {
          if (table === 'identities') {
            return {
              id: 'id-1',
              email: 'admin@suspended.example',
              password_hash: 'hash',
              display_name: 'Admin',
              status: 'active',
            };
          }
          if (table === 'tenants') {
            return { id: '11111111-1111-1111-1111-111111111111', code: 'susp', status: 'suspended' };
          }
          return null;
        }),
      })),
      transaction: jest.fn(() => ({
        execute: async (fn: (trx: unknown) => Promise<unknown>) =>
          fn({
            executeQuery: async () => ({ rows: [] }),
            selectFrom: () => ({
              select: () => ({
                where: function () { return this; },
                executeTakeFirst: async () => ({
                  membership_id: 'm1',
                  tenant_id: '11111111-1111-1111-1111-111111111111',
                  role: 'tenant_admin',
                }),
              }),
            }),
          }),
      })),
    };

    const controller = new AuthController(
      mockDb as never,
      { verify: async () => true, hash: async () => 'h' } as never,
      { signAccessToken: async () => 'tok' } as never,
      { issue: async () => ({ rawToken: 'r', expiresAt: new Date() }) } as never,
    );

    const res = { cookie: jest.fn(), clearCookie: jest.fn() };
    await expect(
      controller.login(
        { email: 'admin@suspended.example', password: 'pw', tenantCode: 'susp' },
        res as never,
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
