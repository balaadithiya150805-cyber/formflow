import type { XMaskHint } from '@formflow/form-package-spec';
import type { FormIR } from '@formflow/schema-compiler';

export function applyMask(value: unknown, mask: XMaskHint): unknown {
  if (value === null || value === undefined) return value;
  const str = String(value);

  switch (mask) {
    case 'full':
      return '****';
    case 'last4':
      return str.length <= 4 ? '****' : '*'.repeat(str.length - 4) + str.slice(-4);
    case 'phone':
      return str.length <= 4 ? '****' : '*'.repeat(str.length - 4) + str.slice(-4);
    case 'email': {
      const atIdx = str.indexOf('@');
      if (atIdx <= 1) return '***@***';
      return `${str[0]}***${str.slice(atIdx)}`;
    }
  }
}

export function maskPayload(
  payload: Record<string, unknown>,
  ir: FormIR,
): Record<string, unknown> {
  const masked: Record<string, unknown> = { ...payload };

  for (const field of ir.fields) {
    if (field.mask && field.key in masked) {
      masked[field.key] = applyMask(masked[field.key], field.mask);
    }
  }

  for (const group of ir.childGroups) {
    const rawItems = masked[group.key];
    if (Array.isArray(rawItems)) {
      masked[group.key] = rawItems.map((item) => {
        if (typeof item !== 'object' || item === null) return item;
        const copy: Record<string, unknown> = { ...(item as Record<string, unknown>) };
        for (const cf of group.fields) {
          if (cf.mask && cf.key in copy) {
            copy[cf.key] = applyMask(copy[cf.key], cf.mask);
          }
        }
        return copy;
      });
    }
  }

  return masked;
}

export function maskTypedRow(
  row: Record<string, unknown>,
  ir: FormIR,
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  for (const field of ir.fields) {
    if (field.mask && field.column in copy) {
      copy[field.column] = applyMask(copy[field.column], field.mask);
    }
  }
  return copy;
}
