import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { WorkflowService } from './workflow.service';

const uuidSchema = z.string().uuid();
const actionBodySchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'RETURN']),
  remarks: z.string().max(1000).optional(),
});

@ApiTags('workflow')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  @Get('tasks/inbox')
  async getInbox(
    @Req() req: AuthenticatedRequest,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : 50;
    const items = await this.workflowService.getInbox(
      req.user!,
      Number.isFinite(parsedLimit) ? parsedLimit : 50,
    );
    return { items };
  }

  @Post('submissions/:id/actions')
  @HttpCode(200)
  async actOnSubmission(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Submission not found' });
    }
    const parsedBody = actionBodySchema.safeParse(body);
    if (!parsedBody.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid workflow action payload',
        details: parsedBody.error.issues,
      });
    }
    return this.workflowService.actOnSubmission(req.user!, parsedId.data, parsedBody.data);
  }
}
