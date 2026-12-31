export const PLATFORM_ROLES = [
  'super_admin',
  'platform_admin',
  'tenant_admin',
  'officer',
  'applicant',
] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown[];
  traceId: string;
}
