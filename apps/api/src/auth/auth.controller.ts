import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import type { PasswordHasher } from '../platform/ports';
import { AuthGuard, type AuthenticatedRequest } from './auth.guard';
import type { JwtTokenService } from './jwt-token.service';
import type { RefreshTokenService } from './refresh-token.service';

export const AUTH_TOKENS = {
  DB: 'FORMFLOW_DB',
  HASHER: 'FORMFLOW_PASSWORD_HASHER',
  JWT: 'FORMFLOW_JWT_SERVICE',
  REFRESH: 'FORMFLOW_REFRESH_SERVICE',
} as const;

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
  tenantCode: z.string().min(1).max(32),
});

const REFRESH_COOKIE = 'ff_refresh';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AUTH_TOKENS.DB) private readonly db: Kysely<Database>,
    @Inject(AUTH_TOKENS.HASHER) private readonly hasher: PasswordHasher,
    @Inject(AUTH_TOKENS.JWT) private readonly jwtService: JwtTokenService,
    @Inject(AUTH_TOKENS.REFRESH) private readonly refreshService: RefreshTokenService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid login payload',
        details: parsed.error.issues,
      });
    }

    const { email, password, tenantCode } = parsed.data;
    const identity = await this.db
      .selectFrom('identities')
      .selectAll()
      .where('email', '=', email.toLowerCase())
      .executeTakeFirst();

    if (!identity || identity.status !== 'active') {
      throw new UnauthorizedException({
        code: 'E_INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    const valid = await this.hasher.verify(identity.password_hash, password);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'E_INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    const tenant = await this.db
      .selectFrom('tenants')
      .select(['id', 'code', 'status'])
      .where('code', '=', tenantCode)
      .executeTakeFirst();

    if (!tenant) {
      throw new UnauthorizedException({
        code: 'E_INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    const membership = await withTenantContext(this.db, tenant.id, (trx) =>
      trx
        .selectFrom('memberships')
        .select(['id as membership_id', 'tenant_id', 'role'])
        .where('identity_id', '=', identity.id)
        .where('tenant_id', '=', tenant.id)
        .where('status', '=', 'active')
        .executeTakeFirst(),
    );

    if (!membership) {
      throw new UnauthorizedException({
        code: 'E_INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    if (tenant.status === 'suspended' && membership.role !== 'super_admin') {
      throw new ForbiddenException({
        code: 'E_TENANT_SUSPENDED',
        message:
          'This organisation account is currently suspended. Please contact FormFlow support.',
      });
    }

    const accessToken = await this.jwtService.signAccessToken({
      sub: identity.id,
      tenantId: membership.tenant_id,
      role: membership.role,
      membershipId: membership.membership_id,
    });

    const isSecureCookie =
      process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
    const refresh = await this.refreshService.issue(identity.id, membership.tenant_id);
    res.cookie(REFRESH_COOKIE, `${membership.tenant_id}.${refresh.rawToken}`, {
      httpOnly: true,
      secure: isSecureCookie,
      sameSite: 'strict',
      expires: refresh.expiresAt,
      path: '/api/v1/auth',
    });

    return {
      accessToken,
      user: {
        id: identity.id,
        email: identity.email,
        displayName: identity.display_name,
        tenantId: membership.tenant_id,
        tenantCode: tenant.code,
        role: membership.role,
      },
    };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookieVal = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!cookieVal || !cookieVal.includes('.')) {
      throw new UnauthorizedException({
        code: 'E_REFRESH_INVALID',
        message: 'Refresh token missing or invalid',
      });
    }

    const [tenantId, rawToken] = cookieVal.split('.', 2);
    if (!tenantId || !rawToken) {
      throw new UnauthorizedException({
        code: 'E_REFRESH_INVALID',
        message: 'Refresh token missing or invalid',
      });
    }

    const rotated = await this.refreshService.rotate(tenantId, rawToken);
    if (!rotated) {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
      throw new UnauthorizedException({
        code: 'E_REFRESH_INVALID',
        message: 'Refresh token expired or revoked',
      });
    }

    const membership = await withTenantContext(this.db, rotated.tenantId, (trx) =>
      trx
        .selectFrom('memberships')
        .select(['id', 'role', 'tenant_id'])
        .where('identity_id', '=', rotated.identityId)
        .where('tenant_id', '=', rotated.tenantId)
        .where('status', '=', 'active')
        .executeTakeFirst(),
    );

    if (!membership) {
      throw new UnauthorizedException({
        code: 'E_REFRESH_INVALID',
        message: 'Membership inactive',
      });
    }

    const tenant = await this.db
      .selectFrom('tenants')
      .select(['status'])
      .where('id', '=', membership.tenant_id)
      .executeTakeFirst();

    if (tenant?.status === 'suspended' && membership.role !== 'super_admin') {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
      throw new ForbiddenException({
        code: 'E_TENANT_SUSPENDED',
        message:
          'This organisation account is currently suspended. Please contact FormFlow support.',
      });
    }

    const accessToken = await this.jwtService.signAccessToken({
      sub: rotated.identityId,
      tenantId: membership.tenant_id,
      role: membership.role,
      membershipId: membership.id,
    });

    const isSecureCookie =
      process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
    res.cookie(REFRESH_COOKIE, `${membership.tenant_id}.${rotated.rawToken}`, {
      httpOnly: true,
      secure: isSecureCookie,
      sameSite: 'strict',
      expires: rotated.expiresAt,
      path: '/api/v1/auth',
    });

    return { accessToken };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
    return { ok: true };
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  me(@Req() req: AuthenticatedRequest) {
    return { user: req.user };
  }
}
