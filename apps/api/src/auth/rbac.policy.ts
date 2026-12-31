import type { PlatformRole } from '@formflow/shared';

export type AuthAction =
  | 'form:publish'
  | 'form:read'
  | 'submission:create'
  | 'submission:read'
  | 'task:act'
  | 'audit:verify'
  | 'billing:manage'
  | 'platform:manage';

export interface PolicyActor {
  actorId: string;
  role: PlatformRole;
}

export interface PolicyResourceContext {
  submitterId?: string;
  ownerId?: string;
}

/**
 * Central declarative RBAC + attribute policy check.
 * Enforces server-side authorization and separation of duties (no self-approval).
 */
export function authorizeAction(
  actor: PolicyActor,
  action: AuthAction,
  resource?: PolicyResourceContext,
): boolean {
  switch (action) {
    case 'platform:manage':
      return actor.role === 'super_admin';
    case 'form:publish':
    case 'audit:verify':
    case 'billing:manage':
      return actor.role === 'tenant_admin';
    case 'form:read':
      return true;
    case 'submission:create':
      return actor.role === 'applicant' || actor.role === 'tenant_admin';
    case 'submission:read':
      if (actor.role === 'tenant_admin' || actor.role === 'officer') return true;
      return resource?.ownerId !== undefined && resource.ownerId === actor.actorId;
    case 'task:act':
      if (actor.role !== 'officer' && actor.role !== 'tenant_admin') return false;
      if (resource?.submitterId && resource.submitterId === actor.actorId) return false;
      return true;
    default:
      return false;
  }
}
