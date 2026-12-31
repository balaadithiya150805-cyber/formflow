import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { SafeFileMimeType } from '@formflow/form-package-spec';
import type { Kysely, Transaction } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { withTenantContext } from '../db/tenant-context';
import type { Database } from '../db/types';
import { MinioStorageService, sanitizeAsciiFilename } from './minio-storage.service';

export const ATTACHMENTS_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
} as const;

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function detectMagicMimeType(buf: Buffer): SafeFileMimeType | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

@Injectable()
export class AttachmentsService {
  constructor(
    @Inject(ATTACHMENTS_TOKENS.APP_DB) private readonly appDb: Kysely<Database>,
    private readonly storage: MinioStorageService,
  ) {}

  async upload(
    actor: AccessTokenClaims,
    input: {
      formCode: string;
      fieldKey: string;
      originalFilename: string;
      buffer: Buffer;
    },
  ) {
    if (!input.buffer || input.buffer.length === 0) {
      throw new BadRequestException({ code: 'E_EMPTY_FILE', message: 'Uploaded file is empty' });
    }
    if (input.buffer.length > MAX_FILE_BYTES) {
      throw new BadRequestException({
        code: 'E_FILE_TOO_LARGE',
        message: 'File exceeds maximum 10 MB limit',
      });
    }

    const detectedMime = detectMagicMimeType(input.buffer);
    if (!detectedMime) {
      throw new BadRequestException({
        code: 'E_INVALID_FILE_MAGIC',
        message: 'Unsupported or spoofed file content (only valid PDF, PNG, JPEG allowed)',
      });
    }

    const sha256Hex = createHash('sha256').update(input.buffer).digest('hex');
    const attachmentId = randomUUID();
    const storageKey = `tenants/${actor.tenantId}/${attachmentId}`;
    const safeFilename = sanitizeAsciiFilename(input.originalFilename);

    await this.storage.putObject(storageKey, input.buffer, detectedMime);

    return withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const row = await trx
        .insertInto('submission_attachments')
        .values({
          id: attachmentId,
          tenant_id: actor.tenantId,
          submission_id: null,
          form_code: input.formCode,
          field_key: input.fieldKey,
          storage_key: storageKey,
          original_filename: safeFilename,
          mime_type: detectedMime,
          size_bytes: input.buffer.length,
          sha256_hex: sha256Hex,
          uploaded_by: actor.sub,
        })
        .returning([
          'id',
          'form_code',
          'field_key',
          'original_filename',
          'mime_type',
          'size_bytes',
          'sha256_hex',
          'created_at',
        ])
        .executeTakeFirstOrThrow();

      await appendAuditEventInTx(trx, {
        tenantId: actor.tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'attachment.uploaded',
        entityType: 'submission_attachment',
        entityId: row.id,
        payload: {
          formCode: input.formCode,
          fieldKey: input.fieldKey,
          mimeType: detectedMime,
          sizeBytes: input.buffer.length,
        },
      });

      return row;
    });
  }

  async getDownloadUrl(actor: AccessTokenClaims, attachmentId: string) {
    const record = await withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const att = await trx
        .selectFrom('submission_attachments')
        .selectAll()
        .where('id', '=', attachmentId)
        .where('tenant_id', '=', actor.tenantId)
        .executeTakeFirst();

      if (!att) return null;

      let submissionApplicantId: string | null = null;
      if (att.submission_id) {
        const sub = await trx
          .selectFrom('submissions')
          .select(['applicant_id'])
          .where('id', '=', att.submission_id)
          .where('tenant_id', '=', actor.tenantId)
          .executeTakeFirst();
        submissionApplicantId = sub?.applicant_id ?? null;
      }

      return { att, submissionApplicantId };
    });

    if (!record) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Attachment not found' });
    }

    const { att, submissionApplicantId } = record;
    const isAdminOrOfficer = actor.role === 'tenant_admin' || actor.role === 'officer';
    const isOwner =
      att.uploaded_by === actor.sub ||
      (submissionApplicantId !== null && submissionApplicantId === actor.sub);

    if (!isAdminOrOfficer && !isOwner) {
      throw new ForbiddenException({
        code: 'E_FORBIDDEN',
        message: 'Not authorized to access this attachment',
      });
    }

    const url = await this.storage.getPresignedDownloadUrl(
      att.storage_key,
      att.original_filename,
      att.mime_type,
      120,
    );

    return {
      url,
      expiresInSeconds: 120,
      filename: att.original_filename,
      mimeType: att.mime_type,
    };
  }

  /**
   * Verifies and binds x-file attachment UUIDs inside the submission/resubmission transaction.
   * Rejects cross-tenant, wrong-form, other-user, or already-bound attachment IDs with 400.
   */
  async bindAttachmentsInTx(
    trx: Transaction<Database>,
    params: {
      tenantId: string;
      actorId: string;
      formCode: string;
      submissionId: string;
      attachmentRefs: Array<{ fieldKey: string; attachmentId: string }>;
      isResubmit?: boolean;
    },
  ): Promise<void> {
    for (const ref of params.attachmentRefs) {
      const att = await trx
        .selectFrom('submission_attachments')
        .select(['id', 'form_code', 'uploaded_by', 'submission_id'])
        .where('id', '=', ref.attachmentId)
        .where('tenant_id', '=', params.tenantId)
        .executeTakeFirst();

      if (!att) {
        throw new BadRequestException({
          code: 'E_ATTACHMENT_INVALID',
          message: `Attachment '${ref.attachmentId}' not found in tenant`,
          details: [{ path: `/${ref.fieldKey}`, message: 'Attachment not found' }],
        });
      }
      if (att.form_code !== params.formCode) {
        throw new BadRequestException({
          code: 'E_ATTACHMENT_WRONG_FORM',
          message: `Attachment '${ref.attachmentId}' belongs to another form`,
          details: [{ path: `/${ref.fieldKey}`, message: 'Attachment belongs to another form' }],
        });
      }
      if (att.uploaded_by !== params.actorId) {
        throw new BadRequestException({
          code: 'E_ATTACHMENT_NOT_OWNED',
          message: `Attachment '${ref.attachmentId}' was not uploaded by caller`,
          details: [{ path: `/${ref.fieldKey}`, message: 'Attachment not owned by caller' }],
        });
      }
      const allowedExisting =
        att.submission_id === null ||
        (params.isResubmit && att.submission_id === params.submissionId);
      if (!allowedExisting) {
        throw new BadRequestException({
          code: 'E_ATTACHMENT_ALREADY_BOUND',
          message: `Attachment '${ref.attachmentId}' is already bound to another submission`,
          details: [{ path: `/${ref.fieldKey}`, message: 'Attachment already bound' }],
        });
      }

      if (att.submission_id === null) {
        await trx
          .updateTable('submission_attachments')
          .set({ submission_id: params.submissionId })
          .where('id', '=', att.id)
          .where('tenant_id', '=', params.tenantId)
          .execute();
      }
    }
  }
}
