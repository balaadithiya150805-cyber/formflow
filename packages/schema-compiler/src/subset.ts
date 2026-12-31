import {
  PACKAGE_LIMITS,
  REGISTERED_X_KEYWORDS,
  SAFE_RELATION_ALLOWLIST,
  xDatasourceSchema,
  xFileSchema,
  xMaskSchema,
  xRelationSchema,
  xStorageSchema,
  type PackageError,
} from '@formflow/form-package-spec';
import { validateFieldKey, validateStorageColumn } from './identifiers.js';

const FORBIDDEN_KEYWORDS = [
  'oneOf',
  'anyOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
  'patternProperties',
] as const;

const ALLOWED_SCALAR_TYPES = new Set(['string', 'number', 'integer', 'boolean']);
const ALLOWED_FORMATS = new Set(['date', 'date-time', 'uuid', 'email']);

export function checkSupportedSubset(formSchema: Record<string, unknown>): PackageError[] {
  const errors: PackageError[] = [];
  const definitions =
    typeof formSchema.definitions === 'object' && formSchema.definitions !== null
      ? (formSchema.definitions as Record<string, unknown>)
      : {};

  let propCount = 0;

  function resolveRef(ref: string, path: string, seen: Set<string>): Record<string, unknown> | null {
    if (!ref.startsWith('#/definitions/')) {
      errors.push({
        code: 'E_REMOTE_REF_UNSUPPORTED',
        path: `${path}/$ref`,
        message: `Only local #/definitions/... $ref is supported (got '${ref}')`,
      });
      return null;
    }
    if (seen.has(ref)) {
      errors.push({
        code: 'E_RECURSIVE_REF_UNSUPPORTED',
        path: `${path}/$ref`,
        message: `Recursive $ref '${ref}' is not supported`,
      });
      return null;
    }
    const defName = ref.slice('#/definitions/'.length);
    const target = definitions[defName];
    if (typeof target !== 'object' || target === null) {
      errors.push({
        code: 'E_REF_NOT_FOUND',
        path: `${path}/$ref`,
        message: `Local definition '${defName}' not found`,
      });
      return null;
    }
    seen.add(ref);
    return target as Record<string, unknown>;
  }

  function inspectNode(
    node: Record<string, unknown>,
    path: string,
    arrayDepth: number,
    seenRefs: Set<string>,
  ): void {
    if (typeof node.$ref === 'string') {
      const resolved = resolveRef(node.$ref, path, new Set(seenRefs));
      if (resolved) inspectNode(resolved, path, arrayDepth, new Set([...seenRefs, node.$ref]));
      return;
    }

    for (const kw of FORBIDDEN_KEYWORDS) {
      if (kw in node) {
        errors.push({
          code: 'E_UNSUPPORTED_CONSTRUCT',
          path: `${path}/${kw}`,
          message: `JSON Schema keyword '${kw}' is not supported in MVP-A`,
        });
      }
    }

    for (const key of Object.keys(node)) {
      if (key.startsWith('x-')) {
        if (!(REGISTERED_X_KEYWORDS as readonly string[]).includes(key)) {
          errors.push({
            code: 'E_UNKNOWN_X_KEYWORD',
            path: `${path}/${key}`,
            message: `Unknown custom keyword '${key}'`,
          });
        }
      }
    }

    if ('x-visible-when' in node) {
      errors.push({
        code: 'E_VISIBLE_WHEN_UNSUPPORTED',
        path: `${path}/x-visible-when`,
        message: 'x-visible-when arrives in MVP-B and is rejected in MVP-A',
      });
    }

    if ('x-datasource' in node) {
      const parsedDs = xDatasourceSchema.safeParse(node['x-datasource']);
      if (!parsedDs.success) {
        errors.push({
          code: 'E_INVALID_X_DATASOURCE',
          path: `${path}/x-datasource`,
          message: 'Invalid x-datasource structure',
        });
      }
    }

    if ('x-file' in node) {
      const parsedFile = xFileSchema.safeParse(node['x-file']);
      if (!parsedFile.success) {
        errors.push({
          code: 'E_INVALID_X_FILE',
          path: `${path}/x-file`,
          message: 'Invalid x-file structure (accept must be pdf/png/jpeg and maxSizeMb <= 10)',
        });
      }
    }

    if ('x-storage' in node) {
      const parsedStorage = xStorageSchema.safeParse(node['x-storage']);
      if (!parsedStorage.success) {
        errors.push({
          code: 'E_INVALID_X_STORAGE',
          path: `${path}/x-storage`,
          message: 'Invalid x-storage hint',
        });
      } else if (parsedStorage.data.column !== undefined) {
        const colErr = validateStorageColumn(
          parsedStorage.data.column,
          `${path}/x-storage/column`,
        );
        if (colErr) errors.push(colErr);
      }
    }

    if ('x-relation' in node) {
      const parsedRel = xRelationSchema.safeParse(node['x-relation']);
      if (!parsedRel.success) {
        errors.push({
          code: 'E_INVALID_X_RELATION',
          path: `${path}/x-relation`,
          message: 'Invalid x-relation structure',
        });
      } else {
        const allowedCols = SAFE_RELATION_ALLOWLIST[parsedRel.data.table];
        if (!allowedCols || !allowedCols.includes(parsedRel.data.column)) {
          errors.push({
            code: 'E_RELATION_FORBIDDEN',
            path: `${path}/x-relation`,
            message: `Target '${parsedRel.data.table}.${parsedRel.data.column}' is not in the safe referenceable allowlist`,
          });
        }
      }
    }

    if ('x-mask' in node) {
      const parsedMask = xMaskSchema.safeParse(node['x-mask']);
      if (!parsedMask.success) {
        errors.push({
          code: 'E_INVALID_X_MASK',
          path: `${path}/x-mask`,
          message: 'Invalid x-mask value',
        });
      }
    }

    const type = node.type;
    if (type === 'object') {
      if (node.additionalProperties === true) {
        errors.push({
          code: 'E_OPEN_ADDITIONAL_PROPERTIES',
          path: `${path}/additionalProperties`,
          message: 'Open additionalProperties: true is not allowed on persisted objects',
        });
      }
      const props = node.properties;
      if (typeof props !== 'object' || props === null || Array.isArray(props)) {
        errors.push({
          code: 'E_MISSING_PROPERTIES',
          path: `${path}/properties`,
          message: 'Object schema must define a properties map',
        });
        return;
      }

      const seenColumns = new Set<string>();
      for (const [propKey, propSchema] of Object.entries(props as Record<string, unknown>)) {
        propCount++;
        if (propCount > PACKAGE_LIMITS.MAX_PROPERTIES) {
          errors.push({
            code: 'E_TOO_MANY_PROPERTIES',
            path: `${path}/properties/${propKey}`,
            message: `Form exceeds max ${PACKAGE_LIMITS.MAX_PROPERTIES} properties`,
          });
          return;
        }
        const propPath = `${path}/properties/${propKey}`;
        const keyErr = validateFieldKey(propKey, propPath);
        if (keyErr) errors.push(keyErr);

        if (typeof propSchema !== 'object' || propSchema === null || Array.isArray(propSchema)) {
          errors.push({
            code: 'E_INVALID_PROPERTY_SCHEMA',
            path: propPath,
            message: 'Property schema must be an object',
          });
          continue;
        }

        const propObj = propSchema as Record<string, unknown>;
        const xStorage = propObj['x-storage'] as { column?: string } | undefined;
        const physicalCol = xStorage?.column ?? `c_${propKey}`;
        if (seenColumns.has(physicalCol)) {
          errors.push({
            code: 'E_COLUMN_COLLISION',
            path: propPath,
            message: `Duplicate physical column '${physicalCol}'`,
          });
        }
        seenColumns.add(physicalCol);

        inspectNode(propObj, propPath, arrayDepth, seenRefs);
      }
      return;
    }

    if (type === 'array') {
      if (arrayDepth >= 1) {
        errors.push({
          code: 'E_NESTED_ARRAY_UNSUPPORTED',
          path,
          message: 'Repeating groups are supported only one level deep',
        });
        return;
      }
      const items = node.items;
      if (typeof items !== 'object' || items === null || Array.isArray(items)) {
        errors.push({
          code: 'E_ARRAY_ITEMS_INVALID',
          path: `${path}/items`,
          message: 'Array items must be a single object schema',
        });
        return;
      }
      const itemObj = items as Record<string, unknown>;
      if (itemObj.type !== 'object') {
        errors.push({
          code: 'E_ARRAY_OF_SCALARS_UNSUPPORTED',
          path: `${path}/items/type`,
          message: 'Arrays of scalars are not supported; wrap in an object group',
        });
        return;
      }
      inspectNode(itemObj, `${path}/items`, arrayDepth + 1, seenRefs);
      return;
    }

    if (typeof type === 'string' && ALLOWED_SCALAR_TYPES.has(type)) {
      if (typeof node.format === 'string' && !ALLOWED_FORMATS.has(node.format)) {
        errors.push({
          code: 'E_UNSUPPORTED_FORMAT',
          path: `${path}/format`,
          message: `Format '${node.format}' is not supported`,
        });
      }
      return;
    }

    errors.push({
      code: 'E_UNSUPPORTED_TYPE',
      path: `${path}/type`,
      message: `Unsupported schema type '${String(type)}'`,
    });
  }

  if (formSchema.type !== 'object') {
    errors.push({
      code: 'E_ROOT_NOT_OBJECT',
      path: '/type',
      message: 'Root form schema must have type: "object"',
    });
    return errors;
  }

  inspectNode(formSchema, '', 0, new Set());
  return errors;
}
