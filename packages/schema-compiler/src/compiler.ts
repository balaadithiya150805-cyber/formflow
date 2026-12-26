import {
  extractRequiredLabelKeys,
  validateLabelCoverage,
  type PackageError,
} from '@formflow/form-package-spec';
import { diffFormIR } from './diff.js';
import {
  exceedsPgIdentifierLimit,
  validateFormCode,
} from './identifiers.js';
import { buildFormIR, type FormIR } from './ir.js';
import { checkPayloadLimits, parseYamlPackage } from './parser.js';
import { buildPublishPlan, type PublishPlan } from './planner.js';
import { checkSupportedSubset } from './subset.js';
import { validatePackageStructure } from './validator.js';

export type CompileResult =
  | { ok: true; plan: PublishPlan }
  | { ok: false; errors: PackageError[] };

export interface CompileOptions {
  tenantKey?: string;
}

/**
 * Pure 8-step schema compilation pipeline (zero I/O).
 * Validates limits, draft-07 schema, supported subset, identifiers, diff, and
 * emits a deterministic dry-run PublishPlan or structured JSON-Pointer errors.
 */
export function compileFormPackage(
  rawInput: unknown,
  previousIR?: FormIR,
  options?: CompileOptions,
): CompileResult {
  const limitErrors = checkPayloadLimits(rawInput);
  if (limitErrors.length > 0) {
    return { ok: false, errors: limitErrors };
  }

  let normalizedInput: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trimStart();
    if (trimmed.startsWith('{')) {
      try {
        normalizedInput = JSON.parse(rawInput);
      } catch (err) {
        return {
          ok: false,
          errors: [
            {
              code: 'E_JSON_PARSE',
              path: '/',
              message: err instanceof Error ? err.message : 'Invalid JSON',
            },
          ],
        };
      }
    } else {
      const yamlRes = parseYamlPackage(rawInput);
      if (!yamlRes.ok) return yamlRes;
      normalizedInput = yamlRes.value;
    }
  }

  const postParseLimits = checkPayloadLimits(normalizedInput);
  if (postParseLimits.length > 0) {
    return { ok: false, errors: postParseLimits };
  }

  const validated = validatePackageStructure(normalizedInput);
  if (!validated.ok) {
    return validated;
  }

  const errors: PackageError[] = [];
  const formCodeErr = validateFormCode(validated.pkg.manifest.code);
  if (formCodeErr) errors.push(formCodeErr);

  errors.push(...checkSupportedSubset(validated.pkg.formSchema));

  if (validated.pkg.workflow) {
    const levels = validated.pkg.workflow.levels;
    for (let i = 0; i < levels.length; i++) {
      const lvl = levels[i]!;
      if (lvl.level !== i + 1) {
        errors.push({
          code: 'E_WORKFLOW_LEVEL_SEQUENCE',
          path: `/workflow/levels/${i}/level`,
          message: `Expected sequential level ${i + 1}, got ${lvl.level}`,
        });
      }
    }
  }

  // Label Coverage Gate: enforce complete translations for all declared languages
  const requiredKeys = extractRequiredLabelKeys(
    validated.pkg.formSchema,
    validated.pkg.uiSchema,
  );
  errors.push(
    ...validateLabelCoverage({
      languages: validated.pkg.manifest.languages,
      requiredKeys,
      labels: validated.pkg.labels,
      allowAutoEnglish: true,
    }),
  );

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Build candidate IR at previous generation first to classify diff
  const prevGen = previousIR?.generation ?? 1;
  const tenantKey = options?.tenantKey;
  const candidateIR = buildFormIR(validated.pkg, prevGen, tenantKey);
  const diff = diffFormIR(previousIR, candidateIR);

  const finalGeneration =
    diff.classification === 'breaking' && previousIR ? previousIR.generation + 1 : prevGen;
  const finalIR =
    finalGeneration === prevGen
      ? candidateIR
      : buildFormIR(validated.pkg, finalGeneration, tenantKey);

  // Enforce PostgreSQL 63-byte identifier limit on generated table & index names
  const identErrors: PackageError[] = [];
  if (exceedsPgIdentifierLimit(`idx_${finalIR.physicalTable}_tenant`)) {
    identErrors.push({
      code: 'E_IDENTIFIER_TOO_LONG',
      path: '/manifest/code',
      message: `Generated table/index identifier for '${finalIR.physicalTable}' exceeds PostgreSQL 63-byte limit`,
    });
  }
  for (const grp of finalIR.childGroups) {
    if (exceedsPgIdentifierLimit(`idx_${grp.tableName}_parent`)) {
      identErrors.push({
        code: 'E_IDENTIFIER_TOO_LONG',
        path: `/properties/${grp.key}`,
        message: `Generated child table/index identifier '${grp.tableName}' exceeds PostgreSQL 63-byte limit`,
      });
    }
  }
  if (identErrors.length > 0) {
    return { ok: false, errors: identErrors };
  }

  const plan = buildPublishPlan(finalIR, diff, previousIR);
  return { ok: true, plan };
}
