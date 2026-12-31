import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  AuthGuard,
  requireAction,
  type AuthenticatedRequest,
} from '../auth/auth.guard';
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
  constructor(private readonly billingService: BillingService) {}

  @Get('public/plans')
  async listPublicPlans() {
    const items = await this.billingService.listPublicPlans();
    return { items };
  }

  @Post('public/subscribe')
  @HttpCode(201)
  async subscribe(@Body() body: unknown) {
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
    return this.billingService.selfServeSubscribe(parsed.data);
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
