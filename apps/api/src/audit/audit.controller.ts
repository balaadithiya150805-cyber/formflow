import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthGuard,
  requireAction,
  type AuthenticatedRequest,
} from '../auth/auth.guard';
import { AuditService } from './audit.service';

@ApiTags('audit')
@ApiBearerAuth()
@UseGuards(AuthGuard, requireAction('audit:verify'))
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('verify')
  async verify(@Req() req: AuthenticatedRequest) {
    return this.auditService.verifyChain(req.user!.tenantId);
  }

  @Get('chain-head')
  async chainHead(@Req() req: AuthenticatedRequest) {
    return { head: await this.auditService.getChainHead(req.user!.tenantId) };
  }
}
