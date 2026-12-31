import type {
  FormPackageInput,
  LabelBundle,
  SupportedLanguage,
  WorkflowDefinition,
  XDatasourceHint,
  XFileHint,
  XMaskHint,
  XRelationHint,
} from '@formflow/form-package-spec';
import { resolveChildTableName, resolveTableName } from './identifiers.js';

export type IrFieldType =
  | 'string'
  | 'uuid'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'date'
  | 'date-time'
  | 'enum';

export interface IrField {
  key: string;
  column: string;
  type: IrFieldType;
  required: boolean;
  maxLength?: number;
  precision?: number;
  scale?: number;
  enumValues?: string[];
  relation?: XRelationHint;
  mask?: XMaskHint;
  file?: XFileHint;
  datasource?: XDatasourceHint;
  indexed: boolean;
}

export interface IrChildGroup {
  key: string;
  tableName: string;
  fields: IrField[];
}

export interface FormIR {
  formCode: string;
  name: string;
  version: number;
  generation: number;
  physicalTable: string;
  languages: SupportedLanguage[];
  fields: IrField[];
  childGroups: IrChildGroup[];
  workflow: WorkflowDefinition | null;
  uiSchema: Record<string, unknown>;
  labels: Partial<Record<SupportedLanguage, LabelBundle>> & { en: LabelBundle };
}

function toTitleLabel(key: string): string {
  return key
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function resolveDef(
  node: Record<string, unknown>,
  definitions: Record<string, unknown>,
): Record<string, unknown> {
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/definitions/')) {
    const defName = node.$ref.slice('#/definitions/'.length);
    const target = definitions[defName];
    if (typeof target === 'object' && target !== null) {
      return resolveDef(target as Record<string, unknown>, definitions);
    }
  }
  return node;
}

function buildField(
  key: string,
  rawNode: Record<string, unknown>,
  requiredSet: Set<string>,
  definitions: Record<string, unknown>,
): IrField {
  const node = resolveDef(rawNode, definitions);
  const xStorage = (node['x-storage'] as Record<string, unknown> | undefined) ?? {};
  const column = typeof xStorage.column === 'string' ? xStorage.column : `c_${key}`;
  const indexed = xStorage.index === true;

  let type: IrFieldType = 'string';
  let enumValues: string[] | undefined;

  if (Array.isArray(node.enum)) {
    type = 'enum';
    enumValues = node.enum.map(String);
  } else if (node.type === 'integer') {
    type = 'integer';
  } else if (node.type === 'number') {
    type = 'number';
  } else if (node.type === 'boolean') {
    type = 'boolean';
  } else if (node.format === 'date') {
    type = 'date';
  } else if (node.format === 'date-time') {
    type = 'date-time';
  } else if (node.format === 'uuid' || node['x-relation'] || node['x-file']) {
    type = 'uuid';
  }

  const maxLength =
    typeof xStorage.maxLength === 'number'
      ? xStorage.maxLength
      : typeof node.maxLength === 'number'
        ? node.maxLength
        : type === 'string'
          ? 255
          : undefined;

  const precision =
    type === 'number'
      ? typeof xStorage.precision === 'number'
        ? xStorage.precision
        : 14
      : undefined;

  const scale =
    type === 'number'
      ? typeof xStorage.scale === 'number'
        ? xStorage.scale
        : 2
      : undefined;

  return {
    key,
    column,
    type,
    required: requiredSet.has(key),
    ...(maxLength !== undefined ? { maxLength } : {}),
    ...(precision !== undefined ? { precision } : {}),
    ...(scale !== undefined ? { scale } : {}),
    ...(enumValues !== undefined ? { enumValues } : {}),
    ...(node['x-relation'] ? { relation: node['x-relation'] as XRelationHint } : {}),
    ...(node['x-mask'] ? { mask: node['x-mask'] as XMaskHint } : {}),
    ...(node['x-file'] ? { file: node['x-file'] as XFileHint } : {}),
    ...(node['x-datasource'] ? { datasource: node['x-datasource'] as XDatasourceHint } : {}),
    indexed,
  };
}

export function buildFormIR(
  pkg: FormPackageInput,
  generation: number,
  tenantKey?: string,
): FormIR {
  const formCode = pkg.manifest.code;
  const schema = pkg.formSchema;
  const definitions =
    typeof schema.definitions === 'object' && schema.definitions !== null
      ? (schema.definitions as Record<string, unknown>)
      : {};

  const requiredSet = new Set(
    Array.isArray(schema.required) ? schema.required.map(String) : [],
  );
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;

  const fields: IrField[] = [];
  const childGroups: IrChildGroup[] = [];
  const autoUi: Record<string, unknown> = {};
  const autoLabels: LabelBundle = { ...(pkg.labels?.en ?? {}) };
  if (!autoLabels['form.title']) {
    autoLabels['form.title'] = pkg.manifest.name;
  }

  for (const [key, rawProp] of Object.entries(properties)) {
    const resolved = resolveDef(rawProp, definitions);
    const labelKey = `field.${key}.label`;
    if (!autoLabels[labelKey]) {
      autoLabels[labelKey] = toTitleLabel(key);
    }

    if (resolved.type === 'array') {
      const items = resolveDef(resolved.items as Record<string, unknown>, definitions);
      const itemReq = new Set(
        Array.isArray(items.required) ? items.required.map(String) : [],
      );
      const itemProps = (items.properties ?? {}) as Record<string, Record<string, unknown>>;
      const childFields: IrField[] = [];
      for (const [childKey, childProp] of Object.entries(itemProps)) {
        const childLabelKey = `field.${key}.${childKey}.label`;
        if (!autoLabels[childLabelKey]) {
          autoLabels[childLabelKey] = toTitleLabel(childKey);
        }
        childFields.push(buildField(childKey, childProp, itemReq, definitions));
      }
      childGroups.push({
        key,
        tableName: resolveChildTableName(formCode, generation, key, tenantKey),
        fields: childFields,
      });
      autoUi[key] = { 'ui:options': { orderable: true } };
    } else {
      const field = buildField(key, resolved, requiredSet, definitions);
      fields.push(field);
      if (field.type === 'date') {
        autoUi[key] = { 'ui:widget': 'date' };
      } else if (field.type === 'enum') {
        autoUi[key] = { 'ui:widget': 'select' };
      } else {
        autoUi[key] = {};
      }
    }
  }

  return {
    formCode,
    name: pkg.manifest.name,
    version: pkg.manifest.version,
    generation,
    physicalTable: resolveTableName(formCode, generation, tenantKey),
    languages: pkg.manifest.languages ?? ['en'],
    fields,
    childGroups,
    workflow: pkg.workflow ?? null,
    uiSchema: pkg.uiSchema ?? autoUi,
    labels: {
      ...(pkg.labels ?? {}),
      en: autoLabels,
    },
  };
}
