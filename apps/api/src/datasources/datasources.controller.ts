import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { FORM_CODE_REGEX } from '@formflow/form-package-spec';
import { z } from 'zod';
import { AuthGuard, requireAction, type AuthenticatedRequest } from '../auth/auth.guard';
import { DatasourcesService } from './datasources.service';

const uuidSchema = z.string().uuid();
const datasourceBodySchema = z.object({
  code: z.string().regex(FORM_CODE_REGEX, 'Invalid datasource code'),
  name: z.string().min(1).max(120),
  kind: z.enum(['static_list', 'csv', 'rest']),
  config: z.record(z.string(), z.unknown()),
  cacheTtlSeconds: z.number().int().min(1).max(86400).default(300),
});

const updateBodySchema = datasourceBodySchema.omit({ code: true });

@ApiTags('datasources')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class DatasourcesController {
  constructor(private readonly datasourcesService: DatasourcesService) {}

  @UseGuards(requireAction('form:publish'))
  @Get('studio/datasources')
  async list(@Req() req: AuthenticatedRequest) {
    const items = await this.datasourcesService.list(req.user!.tenantId);
    return { items };
  }

  @UseGuards(requireAction('form:publish'))
  @Post('studio/datasources')
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = datasourceBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid datasource payload',
        details: parsed.error.issues,
      });
    }
    return this.datasourcesService.create(req.user!, parsed.data);
  }

  @UseGuards(requireAction('form:publish'))
  @Put('studio/datasources/:id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid datasource id' });
    }
    const parsed = updateBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid datasource payload',
        details: parsed.error.issues,
      });
    }
    return this.datasourcesService.update(req.user!, parsedId.data, parsed.data);
  }

  @UseGuards(requireAction('form:publish'))
  @Delete('studio/datasources/:id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid datasource id' });
    }
    return this.datasourcesService.remove(req.user!, parsedId.data);
  }

  @Get('datasources/:code/options')
  async options(@Req() req: AuthenticatedRequest, @Param('code') code: string) {
    if (!FORM_CODE_REGEX.test(code)) {
      throw new BadRequestException({ code: 'E_INVALID_CODE', message: 'Invalid datasource code' });
    }
    return this.datasourcesService.getOptions(req.user!.tenantId, code);
  }
}
