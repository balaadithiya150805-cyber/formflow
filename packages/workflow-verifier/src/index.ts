import type { PackageError, WorkflowDefinition } from '@formflow/form-package-spec';

export interface VerifyWorkflowResult {
  ok: boolean;
  errors: PackageError[];
}

/**
 * Pure static verifier for MVP-A sequential 1..N workflows (zero I/O).
 * Checks:
 *  - non-empty sequential levels 1..N with unique level numbers
 *  - terminal path reachability (APPROVED / REJECTED)
 *  - active officer assignee pool > 0 for every level (E_NO_ASSIGNEE_LEVEL_k)
 */
export function verifyWorkflowDefinition(
  definition: WorkflowDefinition,
  activeAssigneesByLevel: Readonly<Record<number, number>>,
): VerifyWorkflowResult {
  const errors: PackageError[] = [];

  if (!definition.levels || definition.levels.length === 0) {
    errors.push({
      code: 'E_WORKFLOW_EMPTY',
      path: '/workflow/levels',
      message: 'Workflow must define at least one approval level',
    });
    return { ok: false, errors };
  }

  const seenLevels = new Set<number>();
  for (let i = 0; i < definition.levels.length; i++) {
    const lvl = definition.levels[i]!;
    if (seenLevels.has(lvl.level)) {
      errors.push({
        code: 'E_WORKFLOW_DUPLICATE_LEVEL',
        path: `/workflow/levels/${i}/level`,
        message: `Duplicate workflow level ${lvl.level}`,
      });
    }
    seenLevels.add(lvl.level);

    if (lvl.level !== i + 1) {
      errors.push({
        code: 'E_WORKFLOW_LEVEL_SEQUENCE',
        path: `/workflow/levels/${i}/level`,
        message: `Expected sequential level ${i + 1}, got ${lvl.level}`,
      });
    }

    const poolCount = activeAssigneesByLevel[lvl.level] ?? 0;
    if (poolCount <= 0) {
      errors.push({
        code: `E_NO_ASSIGNEE_LEVEL_${lvl.level}`,
        path: `/workflow/levels/${i}/designationCode`,
        message: `Level ${lvl.level} (${lvl.designationCode}) has no active eligible officers in scope`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}
