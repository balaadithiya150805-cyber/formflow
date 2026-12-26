import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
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
import { RuntimeFormsService } from './runtime-forms.service';

const uuidSchema = z.string().uuid();
const formCodeSchema = z.string().regex(/^[a-z0-9]{1,12}$/);

@ApiTags('runtime-forms')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class RuntimeFormsController {
  constructor(private readonly runtimeService: RuntimeFormsService) {}

  @Get('forms')
  @UseGuards(requireAction('form:read'))
  async listForms(@Req() req: AuthenticatedRequest) {
    const items = await this.runtimeService.listPublishedForms(req.user!.tenantId);
    return { items };
  }

  @Get('forms/:code')
  @UseGuards(requireAction('form:read'))
  async getForm(@Req() req: AuthenticatedRequest, @Param('code') code: string) {
    const parsed = formCodeSchema.safeParse(code);
    if (!parsed.success) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
    }
    const form = await this.runtimeService.getPublishedForm(req.user!.tenantId, parsed.data);
    if (!form) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
    }
    return form;
  }

  @Get('forms/:code/schema')
  @UseGuards(requireAction('form:read'))
  async getFormSchemaAlias(@Req() req: AuthenticatedRequest, @Param('code') code: string) {
    return this.getForm(req, code);
  }

  @Post('forms/:code/submissions')
  @HttpCode(201)
  @UseGuards(requireAction('submission:create'))
  async submit(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    const parsed = formCodeSchema.safeParse(code);
    if (!parsed.success) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
    }
    return this.runtimeService.submit(req.user!, parsed.data, body);
  }

  @Put('forms/:code/submissions/:id/resubmit')
  @HttpCode(200)
  @UseGuards(requireAction('submission:create'))
  async resubmit(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsedCode = formCodeSchema.safeParse(code);
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedCode.success || !parsedId.success) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Submission not found' });
    }
    return this.runtimeService.resubmit(req.user!, parsedCode.data, parsedId.data, body);
  }

  @Get('forms/:code/records')
  async listRecords(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
    @Query() query: Record<string, string>,
  ) {
    const actor = req.user!;
    if (actor.role !== 'officer' && actor.role !== 'tenant_admin') {
      throw new ForbiddenException({
        code: 'E_FORBIDDEN',
        message: 'Only officers or tenant admins can query form records',
      });
    }
    const parsedCode = formCodeSchema.safeParse(code);
    if (!parsedCode.success) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Form not found' });
    }

    const { limit, sort, ...filters } = query;
    const parsedLimit = limit ? Number(limit) : 50;
    const items = await this.runtimeService.listFormRecords(
      actor.tenantId,
      parsedCode.data,
      filters,
      sort,
      Number.isFinite(parsedLimit) ? parsedLimit : 50,
    );
    return { items };
  }

  @Get('submissions')
  async listSubmissions(
    @Req() req: AuthenticatedRequest,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : 50;
    const items = await this.runtimeService.listSubmissions(
      req.user!,
      Number.isFinite(parsedLimit) ? parsedLimit : 50,
    );
    return { items };
  }

  @Get('submissions/:id')
  async getSubmissionById(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({
        code: 'E_INVALID_UUID',
        message: 'Invalid submission id format',
      });
    }
    const sub = await this.runtimeService.getSubmissionById(req.user!, parsedId.data);
    if (!sub) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Submission not found' });
    }
    return sub;
  }
}
