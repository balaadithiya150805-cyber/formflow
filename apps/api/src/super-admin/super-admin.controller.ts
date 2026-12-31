import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
import { SuperAdminService } from './super-admin.service';

const uuidSchema = z.string().uuid();

const statusSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

const overridePlanSchema = z.object({
  planCode: z.enum(['starter', 'growth', 'enterprise']),
  note: z.string().max(500).optional(),
});

const updatePlanSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  priceMonthlyInr: z.number().int().min(0).optional(),
  maxForms: z.number().int().min(-1).optional(),
  maxSubmissionsPerMonth: z.number().int().min(-1).optional(),
  maxApprovalLevels: z.number().int().min(1).max(10).optional(),
  customBrandingEnabled: z.boolean().optional(),
  prioritySupport: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const updateServiceRequestSchema = z.object({
  status: z.enum(['submitted', 'in_review', 'scheduled', 'completed']).optional(),
  adminNotes: z.string().max(2000).nullable().optional(),
});

@ApiTags('super-admin')
@ApiBearerAuth()
@UseGuards(AuthGuard, requireAction('platform:manage'))
@Controller('super-admin')
export class SuperAdminController {
  constructor(private readonly superAdminService: SuperAdminService) {}

  @Get('overview')
  async getOverview() {
    return this.superAdminService.getOverview();
  }

  @Get('tenants')
  async listTenants(
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    const validStatus =
      status === 'active' || status === 'suspended' ? status : undefined;
    const items = await this.superAdminService.listTenants({
      search,
      status: validStatus,
    });
    return { items };
  }

  @Patch('tenants/:id/status')
  async updateTenantStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid tenant ID' });
    }
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid status payload',
        details: parsed.error.issues,
      });
    }
    return this.superAdminService.updateTenantStatus(
      req.user!,
      parsedId.data,
      parsed.data.status,
    );
  }

  @Post('tenants/:id/plan')
  async overrideTenantPlan(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid tenant ID' });
    }
    const parsed = overridePlanSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid plan override payload',
        details: parsed.error.issues,
      });
    }
    return this.superAdminService.overrideTenantPlan(
      req.user!,
      parsedId.data,
      parsed.data.planCode,
      parsed.data.note,
    );
  }

  @Get('plans')
  async listPlans() {
    const items = await this.superAdminService.listPlans();
    return { items };
  }

  @Patch('plans/:id')
  async updatePlan(@Param('id') id: string, @Body() body: unknown) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid plan ID' });
    }
    const parsed = updatePlanSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid plan update payload',
        details: parsed.error.issues,
      });
    }
    return this.superAdminService.updatePlan(parsedId.data, parsed.data);
  }

  @Get('service-requests')
  async listServiceRequests() {
    const items = await this.superAdminService.listServiceRequests();
    return { items };
  }

  @Patch('service-requests/:id')
  async updateServiceRequest(@Param('id') id: string, @Body() body: unknown) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid request ID' });
    }
    const parsed = updateServiceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid service request update payload',
        details: parsed.error.issues,
      });
    }
    return this.superAdminService.updateServiceRequest(parsedId.data, parsed.data);
  }
}
