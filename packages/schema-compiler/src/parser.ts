import { parse as parseYaml } from 'yaml';
import { PACKAGE_LIMITS, type PackageError } from '@formflow/form-package-spec';

export type ParseResult =
  | { ok: true; value: unknown }
  | { ok: false; errors: PackageError[] };

/**
 * Parses a YAML Form Package using the safe YAML core schema (no custom tags)
 * and enforces the 1 MB size limit before parsing.
 */
export function parseYamlPackage(yamlText: string): ParseResult {
  const bytes = new TextEncoder().encode(yamlText).byteLength;
  if (bytes > PACKAGE_LIMITS.MAX_PACKAGE_BYTES) {
    return {
      ok: false,
      errors: [
        {
          code: 'E_PACKAGE_TOO_LARGE',
          path: '/',
          message: `Package exceeds max size of ${PACKAGE_LIMITS.MAX_PACKAGE_BYTES} bytes`,
        },
      ],
    };
  }

  try {
    const parsed: unknown = parseYaml(yamlText, { schema: 'core' });
    return { ok: true, value: parsed };
  } catch (err) {
    return {
      ok: false,
      errors: [
        {
          code: 'E_YAML_PARSE',
          path: '/',
          message: err instanceof Error ? err.message : 'Invalid YAML input',
        },
      ],
    };
  }
}

export function checkPayloadLimits(rawOrObj: unknown): PackageError[] {
  const errors: PackageError[] = [];

  if (typeof rawOrObj === 'string') {
    const bytes = new TextEncoder().encode(rawOrObj).byteLength;
    if (bytes > PACKAGE_LIMITS.MAX_PACKAGE_BYTES) {
      errors.push({
        code: 'E_PACKAGE_TOO_LARGE',
        path: '/',
        message: `Package exceeds max size of ${PACKAGE_LIMITS.MAX_PACKAGE_BYTES} bytes`,
      });
      return errors;
    }
  } else {
    const serialized = JSON.stringify(rawOrObj);
    const bytes = new TextEncoder().encode(serialized).byteLength;
    if (bytes > PACKAGE_LIMITS.MAX_PACKAGE_BYTES) {
      errors.push({
        code: 'E_PACKAGE_TOO_LARGE',
        path: '/',
        message: `Package exceeds max size of ${PACKAGE_LIMITS.MAX_PACKAGE_BYTES} bytes`,
      });
      return errors;
    }
  }

  if (typeof rawOrObj === 'object' && rawOrObj !== null) {
    checkDepth(rawOrObj, 0, '', errors);
  }
  return errors;
}

function checkDepth(
  node: unknown,
  depth: number,
  path: string,
  errors: PackageError[],
): void {
  if (depth > PACKAGE_LIMITS.MAX_NESTING_DEPTH) {
    errors.push({
      code: 'E_MAX_DEPTH_EXCEEDED',
      path: path || '/',
      message: `Nesting depth exceeds limit of ${PACKAGE_LIMITS.MAX_NESTING_DEPTH}`,
    });
    return;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      checkDepth(node[i], depth + 1, `${path}/${i}`, errors);
      if (errors.length > 0) return;
    }
    return;
  }

  if (typeof node === 'object' && node !== null) {
    for (const [k, v] of Object.entries(node)) {
      if (k.length > PACKAGE_LIMITS.MAX_KEY_LENGTH) {
        errors.push({
          code: 'E_KEY_TOO_LONG',
          path: `${path}/${k}`,
          message: `Key exceeds max length of ${PACKAGE_LIMITS.MAX_KEY_LENGTH}`,
        });
        return;
      }
      checkDepth(v, depth + 1, `${path}/${k}`, errors);
      if (errors.length > 0) return;
    }
  }
}
