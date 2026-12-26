import type { WorkflowDefinition } from '@formflow/form-package-spec';
import { transitionSubmission, type WorkflowState } from '../src/index.js';

const twoLevelDef: WorkflowDefinition = {
  levels: [
    { level: 1, name: 'Clerk Review', designationCode: 'CLERK', departmentScope: 'submission_department' },
    { level: 2, name: 'Officer Approval', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' },
  ],
};

const initialL1: WorkflowState = {
  status: 'IN_REVIEW',
  currentLevel: 1,
  returnLevel: null,
  applicantId: 'app-1',
  departmentId: 'dept-1',
};

describe('@formflow/workflow-engine', () => {
  it('advances L1 approve -> L2, L2 return -> RETURNED(2), resubmit -> IN_REVIEW(2), L2 approve -> APPROVED', () => {
    const l1 = transitionSubmission(
      twoLevelDef,
      initialL1,
      { id: 'clerk-1', role: 'officer', designationCodes: ['CLERK'], departmentId: 'dept-1' },
      { type: 'APPROVE', remarks: 'Verified' },
    );
    expect(l1.ok).toBe(true);
    if (!l1.ok) return;
    expect(l1.nextState.status).toBe('IN_REVIEW');
    expect(l1.nextState.currentLevel).toBe(2);

    const ret = transitionSubmission(
      twoLevelDef,
      l1.nextState,
      { id: 'tah-1', role: 'officer', designationCodes: ['TAHSILDAR'], departmentId: 'dept-1' },
      { type: 'RETURN', remarks: 'Fix document' },
    );
    expect(ret.ok).toBe(true);
    if (!ret.ok) return;
    expect(ret.nextState.status).toBe('RETURNED');
    expect(ret.nextState.returnLevel).toBe(2);

    const resub = transitionSubmission(
      twoLevelDef,
      ret.nextState,
      { id: 'app-1', role: 'applicant', designationCodes: [], departmentId: null },
      { type: 'RESUBMIT' },
    );
    expect(resub.ok).toBe(true);
    if (!resub.ok) return;
    expect(resub.nextState.status).toBe('IN_REVIEW');
    expect(resub.nextState.currentLevel).toBe(2);
    expect(resub.nextState.returnLevel).toBeNull();

    const final = transitionSubmission(
      twoLevelDef,
      resub.nextState,
      { id: 'tah-1', role: 'officer', designationCodes: ['TAHSILDAR'], departmentId: 'dept-1' },
      { type: 'APPROVE' },
    );
    expect(final.ok).toBe(true);
    if (!final.ok) return;
    expect(final.nextState.status).toBe('APPROVED');
    expect(final.outboxType).toBe('approval.completed');
  });

  it('blocks self-approval, ineligible designation, missing remarks, and terminal-state actions', () => {
    const self = transitionSubmission(
      twoLevelDef,
      initialL1,
      { id: 'app-1', role: 'officer', designationCodes: ['CLERK'], departmentId: 'dept-1' },
      { type: 'APPROVE' },
    );
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.code).toBe('E_SELF_APPROVAL_FORBIDDEN');

    const wrongDesig = transitionSubmission(
      twoLevelDef,
      initialL1,
      { id: 'tah-1', role: 'officer', designationCodes: ['TAHSILDAR'], departmentId: 'dept-1' },
      { type: 'APPROVE' },
    );
    expect(wrongDesig.ok).toBe(false);
    if (!wrongDesig.ok) expect(wrongDesig.code).toBe('E_INELIGIBLE_ACTOR');

    const noRemarks = transitionSubmission(
      twoLevelDef,
      initialL1,
      { id: 'clerk-1', role: 'officer', designationCodes: ['CLERK'], departmentId: 'dept-1' },
      { type: 'RETURN', remarks: '   ' },
    );
    expect(noRemarks.ok).toBe(false);
    if (!noRemarks.ok) expect(noRemarks.code).toBe('E_REMARKS_REQUIRED');

    const rej = transitionSubmission(
      twoLevelDef,
      initialL1,
      { id: 'clerk-1', role: 'officer', designationCodes: ['CLERK'], departmentId: 'dept-1' },
      { type: 'REJECT', remarks: 'Invalid' },
    );
    expect(rej.ok).toBe(true);
    if (!rej.ok) return;

    const afterTerminal = transitionSubmission(
      twoLevelDef,
      rej.nextState,
      { id: 'clerk-1', role: 'officer', designationCodes: ['CLERK'], departmentId: 'dept-1' },
      { type: 'APPROVE' },
    );
    expect(afterTerminal.ok).toBe(false);
    if (!afterTerminal.ok) expect(afterTerminal.code).toBe('E_TERMINAL_STATE');
  });
});
