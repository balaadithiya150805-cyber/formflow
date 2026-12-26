import type { FormIR, IrField } from './ir.js';

export type DiffClassification = 'initial' | 'safe' | 'breaking';

export interface DiffChange {
  kind:
    | 'add_optional_field'
    | 'add_required_field'
    | 'remove_field'
    | 'change_type'
    | 'widen_length'
    | 'narrow_length'
    | 'widen_precision'
    | 'narrow_precision'
    | 'add_enum_value'
    | 'remove_enum_value'
    | 'add_child_group'
    | 'remove_child_group'
    | 'modify_child_group';
  path: string;
  safe: boolean;
  detail: string;
}

export interface SchemaDiff {
  classification: DiffClassification;
  changes: DiffChange[];
}

function fieldSignatureChanged(prev: IrField, next: IrField): DiffChange[] {
  const changes: DiffChange[] = [];
  const path = `/properties/${next.key}`;

  if (prev.type !== next.type) {
    changes.push({
      kind: 'change_type',
      path,
      safe: false,
      detail: `Type changed from ${prev.type} to ${next.type}`,
    });
    return changes;
  }

  if (!prev.required && next.required) {
    changes.push({
      kind: 'add_required_field',
      path,
      safe: false,
      detail: 'Field became required',
    });
  }

  if (prev.maxLength !== undefined && next.maxLength !== undefined) {
    if (next.maxLength > prev.maxLength) {
      changes.push({
        kind: 'widen_length',
        path,
        safe: true,
        detail: `maxLength widened from ${prev.maxLength} to ${next.maxLength}`,
      });
    } else if (next.maxLength < prev.maxLength) {
      changes.push({
        kind: 'narrow_length',
        path,
        safe: false,
        detail: `maxLength narrowed from ${prev.maxLength} to ${next.maxLength}`,
      });
    }
  }

  if (prev.precision !== undefined && next.precision !== undefined) {
    if (next.precision > prev.precision) {
      changes.push({
        kind: 'widen_precision',
        path,
        safe: true,
        detail: `precision widened from ${prev.precision} to ${next.precision}`,
      });
    } else if (next.precision < prev.precision) {
      changes.push({
        kind: 'narrow_precision',
        path,
        safe: false,
        detail: `precision narrowed from ${prev.precision} to ${next.precision}`,
      });
    }
  }

  if (prev.enumValues && next.enumValues) {
    const prevSet = new Set(prev.enumValues);
    const nextSet = new Set(next.enumValues);
    for (const v of prevSet) {
      if (!nextSet.has(v)) {
        changes.push({
          kind: 'remove_enum_value',
          path,
          safe: false,
          detail: `Enum value '${v}' removed`,
        });
      }
    }
    for (const v of nextSet) {
      if (!prevSet.has(v)) {
        changes.push({
          kind: 'add_enum_value',
          path,
          safe: true,
          detail: `Enum value '${v}' added`,
        });
      }
    }
  }

  return changes;
}

export function diffFormIR(previous: FormIR | undefined, next: FormIR): SchemaDiff {
  if (!previous) {
    return { classification: 'initial', changes: [] };
  }

  const changes: DiffChange[] = [];
  const prevFields = new Map(previous.fields.map((f) => [f.key, f]));
  const nextFields = new Map(next.fields.map((f) => [f.key, f]));

  for (const [key] of prevFields) {
    if (!nextFields.has(key)) {
      changes.push({
        kind: 'remove_field',
        path: `/properties/${key}`,
        safe: false,
        detail: `Field '${key}' removed`,
      });
    }
  }

  for (const [key, nextField] of nextFields) {
    const prevField = prevFields.get(key);
    if (!prevField) {
      changes.push({
        kind: nextField.required ? 'add_required_field' : 'add_optional_field',
        path: `/properties/${key}`,
        safe: !nextField.required,
        detail: nextField.required
          ? `Required field '${key}' added without default`
          : `Optional field '${key}' added`,
      });
    } else {
      changes.push(...fieldSignatureChanged(prevField, nextField));
    }
  }

  const prevGroups = new Map(previous.childGroups.map((g) => [g.key, g]));
  const nextGroups = new Map(next.childGroups.map((g) => [g.key, g]));

  for (const [key] of prevGroups) {
    if (!nextGroups.has(key)) {
      changes.push({
        kind: 'remove_child_group',
        path: `/properties/${key}`,
        safe: false,
        detail: `Child group '${key}' removed`,
      });
    }
  }

  for (const [key, nextGroup] of nextGroups) {
    const prevGroup = prevGroups.get(key);
    if (!prevGroup) {
      changes.push({
        kind: 'add_child_group',
        path: `/properties/${key}`,
        safe: true,
        detail: `Child group '${key}' added`,
      });
    } else if (JSON.stringify(prevGroup.fields) !== JSON.stringify(nextGroup.fields)) {
      changes.push({
        kind: 'modify_child_group',
        path: `/properties/${key}`,
        safe: false,
        detail: `Child group '${key}' schema changed`,
      });
    }
  }

  const hasBreaking = changes.some((c) => !c.safe);
  return {
    classification: hasBreaking ? 'breaking' : 'safe',
    changes,
  };
}
