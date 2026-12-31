import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from './labels.js';
import { FORM_CODE_REGEX } from './limits.js';

export const manifestSchema = z
  .object({
    specVersion: z.literal('0.1.0').default('0.1.0'),
    code: z
      .string()
      .regex(FORM_CODE_REGEX, 'Form code must be 1-12 lowercase alphanumeric characters'),
    name: z.string().min(1).max(120),
    version: z.number().int().min(1),
    tenantCode: z.string().min(1).max(32).optional(),
    languages: z.array(z.enum(SUPPORTED_LANGUAGES)).min(1).default(['en']),
  })
  .strict();

export const workflowLevelSchema = z
  .object({
    level: z.number().int().min(1),
    name: z.string().min(1).max(80),
    designationCode: z.string().min(1).max(32),
    departmentScope: z.enum(['submission_department', 'any_department']).default('submission_department'),
  })
  .strict();

export const workflowSchema = z
  .object({
    levels: z.array(workflowLevelSchema).min(1).max(10),
  })
  .strict();

export const labelsSchema = z.record(z.string().min(1).max(128), z.string().min(1).max(500));

export const formPackageInputSchema = z
  .object({
    manifest: manifestSchema,
    formSchema: z.record(z.string(), z.unknown()),
    uiSchema: z.record(z.string(), z.unknown()).optional(),
    workflow: workflowSchema.optional(),
    labels: z
      .object({
        en: labelsSchema.optional(),
        ta: labelsSchema.optional(),
        hi: labelsSchema.optional(),
      })
      .optional(),
  })
  .strict();
