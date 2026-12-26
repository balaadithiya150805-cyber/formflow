import { verifyWorkflowDefinition } from '../src/index.js';

describe('@formflow/workflow-verifier', () => {
  it('passes when levels are sequential 1..N and every level has >= 1 active officer', () => {
    const res = verifyWorkflowDefinition(
      {
        levels: [
          { level: 1, name: 'L1', designationCode: 'CLERK', departmentScope: 'submission_department' },
          { level: 2, name: 'L2', designationCode: 'TAHSILDAR', departmentScope: 'any_department' },
        ],
      },
      { 1: 2, 2: 1 },
    );
    expect(res.ok).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('blocks publish with E_NO_ASSIGNEE_LEVEL_k when a level has zero active officers', () => {
    const res = verifyWorkflowDefinition(
      {
        levels: [
          { level: 1, name: 'L1', designationCode: 'CLERK', departmentScope: 'submission_department' },
          { level: 2, name: 'L2', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' },
        ],
      },
      { 1: 1, 2: 0 },
    );
    expect(res.ok).toBe(false);
    expect(res.errors[0]?.code).toBe('E_NO_ASSIGNEE_LEVEL_2');
  });

  it('rejects non-sequential or duplicate levels', () => {
    const res = verifyWorkflowDefinition(
      {
        levels: [
          { level: 1, name: 'L1', designationCode: 'CLERK', departmentScope: 'submission_department' },
          { level: 3, name: 'L3', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' },
        ],
      },
      { 1: 1, 3: 1 },
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'E_WORKFLOW_LEVEL_SEQUENCE')).toBe(true);
  });
});
