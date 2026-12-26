export const FORM_PACKAGE_SPEC_VERSION = '0.1.0';

export const PACKAGE_LIMITS = {
  MAX_PACKAGE_BYTES: 1_048_576, // 1 MB
  MAX_NESTING_DEPTH: 8,
  MAX_PROPERTIES: 500,
  MAX_KEY_LENGTH: 64,
} as const;

export const FORM_CODE_REGEX = /^[a-z0-9]{1,12}$/;
export const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,40}$/;

export const SYSTEM_COLUMN_NAMES = new Set([
  'id',
  'tenant_id',
  'submission_id',
  'revision_no',
  'parent_id',
  'created_at',
]);
