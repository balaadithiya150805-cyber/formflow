import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { FORM_CODE_REGEX } from '@formflow/form-package-spec';
import { z } from 'zod';
import {
  AuthGuard,
  requireAction,
  type AuthenticatedRequest,
} from '../auth/auth.guard';
import { FormStudioService } from './studio.service';

const uuidSchema = z.string().uuid();
const draftBodySchema = z.object({
  code: z.string().regex(FORM_CODE_REGEX, 'Invalid form code'),
  name: z.string().min(1).max(120),
  builderModel: z.record(z.string(), z.unknown()),
  workflow: z.record(z.string(), z.unknown()).nullable().optional(),
  labels: z.record(z.string(), z.unknown()).optional(),
});

@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(AuthGuard, requireAction('form:publish'))
@Controller('studio/drafts')
export class FormStudioController {
  constructor(private readonly studioService: FormStudioService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const items = await this.studioService.listDrafts(req.user!.tenantId);
    return { items };
  }

  @Get(':id')
  async getOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid draft id' });
    }
    const draft = await this.studioService.getDraft(req.user!.tenantId, parsedId.data);
    if (!draft) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Draft not found' });
    }
    return draft;
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = draftBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid draft payload',
        details: parsed.error.issues,
      });
    }
    return this.studioService.createDraft(req.user!, parsed.data);
  }

  @Put(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid draft id' });
    }
    const parsed = draftBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid draft payload',
        details: parsed.error.issues,
      });
    }
    return this.studioService.updateDraft(req.user!, parsedId.data, parsed.data);
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid draft id' });
    }
    return this.studioService.deleteDraft(req.user!, parsedId.data);
  }
}
