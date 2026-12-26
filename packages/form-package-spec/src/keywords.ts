import { z } from 'zod';

export const REGISTERED_X_KEYWORDS = [
  'x-storage',
  'x-relation',
  'x-mask',
  'x-datasource',
  'x-visible-when',
] as const;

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
    connector: z.string().min(1).max(64),
    lookup: z.string().min(1).max(64),
  })
  .strict();

export type XStorageHint = z.infer<typeof xStorageSchema>;
export type XRelationHint = z.infer<typeof xRelationSchema>;
export type XMaskHint = z.infer<typeof xMaskSchema>;
export type XDatasourceHint = z.infer<typeof xDatasourceSchema>;
