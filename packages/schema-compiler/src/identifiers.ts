import {
  FIELD_KEY_REGEX,
  FORM_CODE_REGEX,
  SYSTEM_COLUMN_NAMES,
  type PackageError,
} from '@formflow/form-package-spec';
import { PG_RESERVED_WORDS } from './reserved-words.js';

const STORAGE_COLUMN_REGEX = /^c_[a-z][a-z0-9_]{0,40}$/;
const TENANT_KEY_REGEX = /^[0-9a-f]{8}$/;
export const PG_MAX_IDENTIFIER_BYTES = 63;

export function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

export function validateFormCode(code: string, path = '/manifest/code'): PackageError | null {
  if (!FORM_CODE_REGEX.test(code) || PG_RESERVED_WORDS.has(code)) {
    return {
      code: 'E_INVALID_FORM_CODE',
      path,
      message: 'Form code must match ^[a-z0-9]{1,12}$ and not be a reserved SQL word',
    };
  }
  return null;
}

export function validateFieldKey(key: string, path: string): PackageError | null {
  if (SYSTEM_COLUMN_NAMES.has(key)) {
    return {
      code: 'E_SYSTEM_COLUMN_COLLISION',
      path,
      message: `Field key '${key}' collides with a reserved system column`,
    };
  }
  if (PG_RESERVED_WORDS.has(key.toLowerCase())) {
    return {
      code: 'E_RESERVED_IDENTIFIER',
      path,
      message: `Field key '${key}' is a PostgreSQL reserved word`,
    };
  }
  if (!FIELD_KEY_REGEX.test(key)) {
    return {
      code: 'E_INVALID_IDENTIFIER',
      path,
      message: `Field key '${key}' must match ^[a-z][a-z0-9_]{0,40}$ (ASCII lowercase)`,
    };
  }
  return null;
}

/**
 * Validates x-storage.column through the same strict ASCII whitelist,
 * c_ prefix rule, system column check, and PostgreSQL reserved-word blocklist.
 */
export function validateStorageColumn(column: string, path: string): PackageError | null {
  if (!STORAGE_COLUMN_REGEX.test(column)) {
    return {
      code: 'E_INVALID_STORAGE_COLUMN',
      path,
      message: `x-storage.column '${column}' must match ^c_[a-z][a-z0-9_]{0,40}$`,
    };
  }
  const bare = column.slice(2);
  if (SYSTEM_COLUMN_NAMES.has(column) || SYSTEM_COLUMN_NAMES.has(bare)) {
    return {
      code: 'E_SYSTEM_COLUMN_COLLISION',
      path,
      message: `x-storage.column '${column}' collides with a system column`,
    };
  }
  if (PG_RESERVED_WORDS.has(column.toLowerCase()) || PG_RESERVED_WORDS.has(bare.toLowerCase())) {
    return {
      code: 'E_RESERVED_IDENTIFIER',
      path,
      message: `x-storage.column '${column}' uses a PostgreSQL reserved word`,
    };
  }
  return null;
}

export function resolveTableName(
  formCode: string,
  generation: number,
  tenantKey?: string,
): string {
  if (tenantKey !== undefined) {
    if (!TENANT_KEY_REGEX.test(tenantKey)) {
      throw new Error('tenantKey must be 8 lowercase hex characters');
    }
    return `t_${tenantKey}_f_${formCode}_g${generation}`;
  }
  return `f_${formCode}_g${generation}`;
}

export function resolveChildTableName(
  formCode: string,
  generation: number,
  groupKey: string,
  tenantKey?: string,
): string {
  const base = resolveTableName(formCode, generation, tenantKey);
  return `${base}_${groupKey}`;
}

export function exceedsPgIdentifierLimit(ident: string): boolean {
  return new TextEncoder().encode(ident).byteLength > PG_MAX_IDENTIFIER_BYTES;
}
