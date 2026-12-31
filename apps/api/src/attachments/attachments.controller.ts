import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FIELD_KEY_REGEX, FORM_CODE_REGEX } from '@formflow/form-package-spec';
import { z } from 'zod';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AttachmentsService } from './attachments.service';

const uuidSchema = z.string().uuid();
const uploadBodySchema = z.object({
  formCode: z.string().regex(FORM_CODE_REGEX, 'Invalid formCode'),
  fieldKey: z.string().regex(FIELD_KEY_REGEX, 'Invalid fieldKey'),
});

@ApiTags('attachments')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('attachments')
export class AttachmentsController {
  constructor(private readonly attachmentsService: AttachmentsService) {}

  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async upload(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: unknown,
  ) {
    if (!file) {
      throw new BadRequestException({ code: 'E_FILE_REQUIRED', message: 'Missing file' });
    }
    const parsed = uploadBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'E_VALIDATION',
        message: 'Invalid upload metadata',
        details: parsed.error.issues,
      });
    }
    return this.attachmentsService.upload(req.user!, {
      formCode: parsed.data.formCode,
      fieldKey: parsed.data.fieldKey,
      originalFilename: file.originalname,
      buffer: file.buffer,
    });
  }

  @Get(':id/download-url')
  async downloadUrl(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new BadRequestException({ code: 'E_INVALID_UUID', message: 'Invalid attachment id' });
    }
    return this.attachmentsService.getDownloadUrl(req.user!, parsedId.data);
  }
}
