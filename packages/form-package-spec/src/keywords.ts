import { z } from 'zod';
import { FORM_CODE_REGEX } from './limits.js';

export const REGISTERED_X_KEYWORDS = [
  'x-storage',
  'x-relation',
  'x-mask',
  'x-datasource',
  'x-file',
  'x-visible-when',
] as const;

export const SAFE_FILE_ACCEPT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;

export type SafeFileMimeType = (typeof SAFE_FILE_ACCEPT_MIME_TYPES)[number];

/**
 * Strict allowlist of platform-owned tables/columns that a form field may
 * reference via x-relation. Sensitive tables (identities, refresh_tokens,
 * audit_logs, etc.) are intentionally excluded.
 */
export const SAFE_RELATION_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  departments: ['id'],
  designations: ['id'],
};

export const xStorageSchema = z
  .object({
    column: z.string().min(1).max(64).optional(),
    index: z.boolean().optional(),
    maxLength: z.number().int().min(1).max(10000).optional(),
    precision: z.number().int().min(1).max(38).optional(),
    scale: z.number().int().min(0).max(18).optional(),
  })
  .strict();

export const xRelationSchema = z
  .object({
    table: z.string().min(1).max(64),
    column: z.string().min(1).max(64),
  })
  .strict();

export const xMaskSchema = z.enum(['last4', 'full', 'email', 'phone']);

export const xDatasourceSchema = z
  .object({
    datasourceCode: z
      .string()
      .regex(FORM_CODE_REGEX, 'Datasource code must be 1-12 lowercase alphanumeric characters'),
    valueField: z.string().min(1).max(64).default('value'),
    labelField: z.string().min(1).max(64).default('label'),
  })
  .strict();

export const xFileSchema = z
  .object({
    accept: z
      .array(z.enum(SAFE_FILE_ACCEPT_MIME_TYPES))
      .min(1)
      .default(['application/pdf', 'image/png', 'image/jpeg']),
    maxSizeMb: z.number().min(0.1).max(10).default(5),
  })
  .strict();

export type XStorageHint = z.infer<typeof xStorageSchema>;
export type XRelationHint = z.infer<typeof xRelationSchema>;
export type XMaskHint = z.infer<typeof xMaskSchema>;
export type XDatasourceHint = z.infer<typeof xDatasourceSchema>;
export type XFileHint = z.infer<typeof xFileSchema>;
