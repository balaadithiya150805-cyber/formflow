import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  AuthGuard,
  requireAction,
  type AuthenticatedRequest,
} from '../auth/auth.guard';
import {
  BrandingService,
  HEX_COLOR_RE,
  type UploadedFileLike,
} from '../branding/branding.service';
import { BillingService } from './billing.service';

const planCodeSchema = z.enum(['starter', 'growth', 'enterprise']);
const paymentMethodSchema = z.enum(['simulated_upi', 'simulated_card', 'free_tier']);
const billingCycleSchema = z.enum(['monthly', 'annual']).optional();

const subscribeSchema = z.object({
  orgName: z.string().trim().min(2).max(120),
  tenantCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/, {
      message: 'Organisation code must be 3-32 lowercase letters, numbers, or hyphens.',
    }),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().email().max(255),
  adminPassword: z.string().min(8).max(128),
  planCode: planCodeSchema,
  paymentMethod: paymentMethodSchema,
  billingCycle: billingCycleSchema,
});

const changePlanSchema = z.object({
  planCode: planCodeSchema,
  paymentMethod: paymentMethodSchema,
  billingCycle: billingCycleSchema,
});

const serviceRequestSchema = z.object({
  serviceType: z.enum([
    'custom_form_digitization',
    'workflow_setup',
    'private_deployment',
    'training',
  ]),
  title: z.string().trim().min(3).max(160),
  details: z.string().trim().min(5).max(2000),
});

@ApiTags('billing')
@Controller()
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly brandingService: BrandingService,
  ) {}

  @Get('public/plans')
  async listPublicPlans() {
    const items = await this.billingService.listPublicPlans();
    return { items };
  }

  @Post('public/subscribe')
  @HttpCode(201)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'logo', maxCount: 1 },
        { name: 'banner', maxCount: 1 },
        { name: 'loginCover', maxCount: 1 },
      ],
      { limits: { fileSize: 5 * 1024 * 1024 } },
    ),
  )
  async subscribe(
    @Body() body: unknown,
    @UploadedFiles()
    files?: {
      logo?: UploadedFileLike[];
      banner?: UploadedFileLike[];
      loginCover?: UploadedFileLike[];
    },
  ) {
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: parsed.error.issues[0]?.message ?? 'Invalid subscription details',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const rawBody = (typeof body === 'object' && body !== null ? body : {}) as Record<
      string,
      string | undefined
    >;
    const brandingFiles = {
      logo: files?.logo?.[0],
      banner: files?.banner?.[0],
      loginCover: files?.loginCover?.[0],
    };
    const hasBrandingFiles = Boolean(
      brandingFiles.logo || brandingFiles.banner || brandingFiles.loginCover,
    );
    const hasBrandingFields = Boolean(
      rawBody.displayName || rawBody.tagline || rawBody.primaryColor || rawBody.footerText,
    );

    if (rawBody.primaryColor && !HEX_COLOR_RE.test(rawBody.primaryColor)) {
      throw new BadRequestException({
        code: 'E_INVALID_COLOR',
        message: 'Primary color must be a valid 6-digit hex code (e.g., #5B3FD6).',
      });
    }

    if (hasBrandingFiles && parsed.data.planCode === 'starter') {
      throw new ForbiddenException({
        code: 'PLAN_LIMIT_EXCEEDED',
        limitType: 'custom_branding',
        message:
          'Custom branding is not included on the Starter plan. Please choose Growth or Enterprise.',
      });
    }

    const result = await this.billingService.selfServeSubscribe(
      parsed.data,
      hasBrandingFiles || hasBrandingFields
        ? {
            brandingService: this.brandingService,
            metadata: {
              displayName: rawBody.displayName,
              tagline: rawBody.tagline,
              primaryColor: rawBody.primaryColor || '#5B3FD6',
              footerText: rawBody.footerText,
            },
            files: brandingFiles,
          }
        : undefined,
    );

    return result;
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, requireAction('billing:manage'))
  @Get('billing/overview')
  async getOverview(@Req() req: AuthenticatedRequest) {
    return this.billingService.getBillingOverview(req.user!.tenantId);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, requireAction('billing:manage'))
  @Post('billing/change-plan')
  @HttpCode(200)
  async changePlan(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = changePlanSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: parsed.error.issues[0]?.message ?? 'Invalid plan change payload',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return this.billingService.changePlan(req.user!, parsed.data);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, requireAction('billing:manage'))
  @Get('billing/service-requests')
  async listServiceRequests(@Req() req: AuthenticatedRequest) {
    const items = await this.billingService.listServiceRequests(req.user!.tenantId);
    return { items };
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, requireAction('billing:manage'))
  @Post('billing/service-requests')
  @HttpCode(201)
  async createServiceRequest(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = serviceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: parsed.error.issues[0]?.message ?? 'Invalid service request payload',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return this.billingService.createServiceRequest(req.user!, parsed.data);
  }
}
