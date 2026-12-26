import type { z } from 'zod';
import type {
  formPackageInputSchema,
  labelsSchema,
  manifestSchema,
  workflowLevelSchema,
  workflowSchema,
} from './schemas.js';

export type Manifest = z.infer<typeof manifestSchema>;
export type WorkflowLevel = z.infer<typeof workflowLevelSchema>;
export type WorkflowDefinition = z.infer<typeof workflowSchema>;
export type LabelBundle = z.infer<typeof labelsSchema>;
export type FormPackageInput = z.infer<typeof formPackageInputSchema>;

export interface PackageError {
  code: string;
  path: string;
  message: string;
}
