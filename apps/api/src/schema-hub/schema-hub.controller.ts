import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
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
import { SchemaHubService } from './schema-hub.service';

const uuidSchema = z.string().uuid();
const formCodeSchema = z.string().regex(/^[a-z0-9]{1,12}$/);

@ApiTags('schema-hub')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class SchemaHubController {
  constructor(private readonly hubService: SchemaHubService) {}

  @Post('hub/preview')
  @HttpCode(200)
  @UseGuards(requireAction('form:publish'))
  async preview(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const plan = await this.hubService.preview(req.user!.tenantId, body);
    return { valid: true, plan };
  }

  @Post('hub/publish')
  @HttpCode(201)
  @UseGuards(requireAction('form:publish'))
  async publish(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.hubService.publish(req.user!, body);
  }

  @Get('hub/forms')
  @UseGuards(requireAction('form:read'))
  async listForms(@Req() req: AuthenticatedRequest) {
    const items = await this.hubService.listForms(req.user!.tenantId);
    return { items };
  }

  @Get('hub/forms/:id')
  @UseGuards(requireAction('form:read'))
  async getFormById(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_INVALID_UUID',
        message: 'Invalid form id format',
      });
    }

    const form = await this.hubService.getFormById(req.user!.tenantId, parsed.data);
    if (!form) {
      throw new NotFoundException({
        code: 'E_NOT_FOUND',
        message: 'Form not found',
      });
    }
    return form;
  }

  @Get('forms/:code/openapi.json')
  @UseGuards(requireAction('form:read'))
  async getOpenApi(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
  ) {
    const parsed = formCodeSchema.safeParse(code);
    if (!parsed.success) {
      throw new NotFoundException({
        code: 'E_NOT_FOUND',
        message: 'Form not found',
      });
    }

    const spec = await this.hubService.getOpenApiByCode(req.user!.tenantId, parsed.data);
    if (!spec) {
      throw new NotFoundException({
        code: 'E_NOT_FOUND',
        message: 'Form not found',
      });
    }
    return spec;
  }

  @Delete('hub/forms/:code')
  @HttpCode(200)
  @UseGuards(requireAction('form:publish'))
  async deleteForm(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
  ) {
    const parsed = formCodeSchema.safeParse(code);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_INVALID_CODE',
        message: 'Invalid form code format',
      });
    }
    return this.hubService.deleteFormByCode(req.user!, parsed.data);
  }
}
