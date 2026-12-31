import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  Req,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  AuthGuard,
  requireAction,
  type AuthenticatedRequest,
} from '../auth/auth.guard';
import {
  BrandingService,
  type BrandingAssetKind,
  type UploadedFileLike,
} from './branding.service';

@ApiTags('branding')
@Controller()
export class BrandingController {
  constructor(private readonly brandingService: BrandingService) {}

  @Get('public/tenants/:code/branding')
  async getPublicBranding(@Param('code') code: string) {
    const branding = await this.brandingService.getPublicBranding(code);
    if (!branding) {
      throw new NotFoundException({
        code: 'E_NOT_FOUND',
        message: 'Organisation not found or suspended.',
      });
    }
    return branding;
  }

  @Get('public/tenants/:code/branding/:asset')
  async getPublicBrandingAsset(
    @Param('code') code: string,
    @Param('asset') asset: string,
    @Res() res: Response,
  ) {
    if (asset !== 'logo' && asset !== 'banner' && asset !== 'login-cover') {
      throw new BadRequestException({
        code: 'E_INVALID_ASSET',
        message: 'Asset must be logo, banner, or login-cover.',
      });
    }
    const obj = await this.brandingService.getPublicBrandingAsset(
      code,
      asset as BrandingAssetKind,
    );
    if (!obj) {
      throw new NotFoundException({
        code: 'E_NOT_FOUND',
        message: 'Branding asset not found.',
      });
    }
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(obj.body);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @Get('branding/current')
  async getCurrentBranding(@Req() req: AuthenticatedRequest) {
    const branding = await this.brandingService.getCurrentTenantBranding(req.user!.tenantId);
    if (!branding) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Tenant not found' });
    }
    return branding;
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, requireAction('billing:manage'))
  @Get('branding')
  async getAdminBranding(@Req() req: AuthenticatedRequest) {
    const branding = await this.brandingService.getCurrentTenantBranding(req.user!.tenantId);
    if (!branding) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Tenant not found' });
    }
    return branding;
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, requireAction('billing:manage'))
  @Put('branding')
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
  async updateBranding(
    @Req() req: AuthenticatedRequest,
    @Body() body: Record<string, string | undefined>,
    @UploadedFiles()
    files: {
      logo?: UploadedFileLike[];
      banner?: UploadedFileLike[];
      loginCover?: UploadedFileLike[];
    },
  ) {
    return this.brandingService.updateTenantBranding(
      req.user!,
      {
        displayName: body.displayName,
        tagline: body.tagline,
        primaryColor: body.primaryColor || undefined,
        footerText: body.footerText,
        removeLogo: body.removeLogo === 'true',
        removeBanner: body.removeBanner === 'true',
        removeLoginCover: body.removeLoginCover === 'true',
      },
      {
        logo: files?.logo?.[0],
        banner: files?.banner?.[0],
        loginCover: files?.loginCover?.[0],
      },
    );
  }
}
