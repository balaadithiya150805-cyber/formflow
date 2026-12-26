import type { WorkflowDefinition } from '@formflow/form-package-spec';
import type { PlatformRole } from '@formflow/shared';

export const WORKFLOW_ENGINE_VERSION = '0.1.0';

export type WorkflowStatus =
  | 'SUBMITTED'
  | 'IN_REVIEW'
  | 'RETURNED'
  | 'APPROVED'
  | 'REJECTED';

export interface WorkflowState {
  status: WorkflowStatus;
  currentLevel: number | null;
  returnLevel: number | null;
  applicantId: string;
  departmentId: string | null;
}

export interface WorkflowActor {
  id: string;
  role: PlatformRole;
  designationCodes: readonly string[];
  departmentId: string | null;
}

export type WorkflowEvent =
  | { type: 'APPROVE'; remarks?: string }
  | { type: 'REJECT'; remarks: string }
  | { type: 'RETURN'; remarks: string }
  | { type: 'RESUBMIT' };

export type WorkflowTransitionResult =
  | {
      ok: true;
      nextState: WorkflowState;
      actedLevel: number;
      outboxType: 'task.assigned' | 'status.changed' | 'approval.completed';
    }
  | {
      ok: false;
      code:
        | 'E_TERMINAL_STATE'
        | 'E_INVALID_STATE'
        | 'E_SELF_APPROVAL_FORBIDDEN'
        | 'E_INELIGIBLE_ACTOR'
        | 'E_REMARKS_REQUIRED';
      httpStatus: 400 | 403 | 409;
      message: string;
    };

/**
 * Pure deterministic sequential 1..N workflow state machine (zero I/O).
 * Enforces:
 *  - No actions on terminal states (APPROVED, REJECTED)
 *  - Strict no-self-approval (actor.id !== state.applicantId)
 *  - Matching level designation (+ department scope)
 *  - RETURN remembers level k; RESUBMIT re-enters IN_REVIEW at level k
 */
export function transitionSubmission(
  definition: WorkflowDefinition,
  state: WorkflowState,
  actor: WorkflowActor,
  event: WorkflowEvent,
): WorkflowTransitionResult {
  if (state.status === 'APPROVED' || state.status === 'REJECTED') {
    return {
      ok: false,
      code: 'E_TERMINAL_STATE',
      httpStatus: 409,
      message: `Submission is already in terminal state ${state.status}`,
    };
  }

  if (event.type === 'RESUBMIT') {
    if (state.status !== 'RETURNED' || state.returnLevel === null) {
      return {
        ok: false,
        code: 'E_INVALID_STATE',
        httpStatus: 409,
        message: 'Only RETURNED submissions can be resubmitted',
      };
    }
    if (actor.id !== state.applicantId) {
      return {
        ok: false,
        code: 'E_INELIGIBLE_ACTOR',
        httpStatus: 403,
        message: 'Only the original applicant can resubmit',
      };
    }
    const resumeLevel = state.returnLevel;
    return {
      ok: true,
      actedLevel: resumeLevel,
      outboxType: 'task.assigned',
      nextState: {
        ...state,
        status: 'IN_REVIEW',
        currentLevel: resumeLevel,
        returnLevel: null,
      },
    };
  }

  // APPROVE / REJECT / RETURN
  if (state.status !== 'IN_REVIEW' || state.currentLevel === null) {
    return {
      ok: false,
      code: 'E_INVALID_STATE',
      httpStatus: 409,
      message: `Cannot perform ${event.type} while status is ${state.status}`,
    };
  }

  if (actor.id === state.applicantId) {
    return {
      ok: false,
      code: 'E_SELF_APPROVAL_FORBIDDEN',
      httpStatus: 403,
      message: 'Submitter cannot act on their own submission',
    };
  }

  if (actor.role !== 'officer' && actor.role !== 'tenant_admin') {
    return {
      ok: false,
      code: 'E_INELIGIBLE_ACTOR',
      httpStatus: 403,
      message: 'Actor role is not permitted to perform workflow actions',
    };
  }

  const levelDef = definition.levels.find((l) => l.level === state.currentLevel);
  if (!levelDef) {
    return {
      ok: false,
      code: 'E_INVALID_STATE',
      httpStatus: 409,
      message: `Workflow level ${state.currentLevel} not found in definition`,
    };
  }

  if (!actor.designationCodes.includes(levelDef.designationCode)) {
    return {
      ok: false,
      code: 'E_INELIGIBLE_ACTOR',
      httpStatus: 403,
      message: `Actor lacks required designation ${levelDef.designationCode} for level ${levelDef.level}`,
    };
  }

  if (
    levelDef.departmentScope === 'submission_department' &&
    state.departmentId !== null &&
    actor.departmentId !== state.departmentId
  ) {
    return {
      ok: false,
      code: 'E_INELIGIBLE_ACTOR',
      httpStatus: 403,
      message: 'Actor department does not match submission department',
    };
  }

  if ((event.type === 'REJECT' || event.type === 'RETURN') && !event.remarks?.trim()) {
    return {
      ok: false,
      code: 'E_REMARKS_REQUIRED',
      httpStatus: 400,
      message: `Remarks are required for ${event.type}`,
    };
  }

  const current = state.currentLevel;
  const maxLevel = definition.levels.length;

  if (event.type === 'APPROVE') {
    if (current < maxLevel) {
      return {
        ok: true,
        actedLevel: current,
        outboxType: 'task.assigned',
        nextState: {
          ...state,
          status: 'IN_REVIEW',
          currentLevel: current + 1,
          returnLevel: null,
        },
      };
    }
    return {
      ok: true,
      actedLevel: current,
      outboxType: 'approval.completed',
      nextState: {
        ...state,
        status: 'APPROVED',
        currentLevel: null,
        returnLevel: null,
      },
    };
  }

  if (event.type === 'REJECT') {
    return {
      ok: true,
      actedLevel: current,
      outboxType: 'status.changed',
      nextState: {
        ...state,
        status: 'REJECTED',
        currentLevel: null,
        returnLevel: null,
      },
    };
  }

  // RETURN: remember level k
  return {
    ok: true,
    actedLevel: current,
    outboxType: 'status.changed',
    nextState: {
      ...state,
      status: 'RETURNED',
      currentLevel: null,
      returnLevel: current,
    },
  };
}
