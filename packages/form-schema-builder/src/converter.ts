import type {
  FormPackageInput,
  LabelBundle,
  SupportedLanguage,
  WorkflowDefinition,
  WorkflowLevel,
  XDatasourceHint,
  XFileHint,
  XMaskHint,
  XRelationHint,
} from '@formflow/form-package-spec';
import type {
  BuilderField,
  BuilderFieldKind,
  BuilderWarning,
  FormBuilderModel,
  ParseBuilderResult,
} from './types.js';

function compileScalarField(
  field: BuilderField,
  labelPrefix: string,
  labels: LabelBundle,
): { schema: Record<string, unknown>; ui: Record<string, unknown> } {
  const labelKey = `${labelPrefix}.label`;
  labels[labelKey] = field.label || field.key;

  const ui: Record<string, unknown> = {};
  if (field.help) {
    const helpKey = `${labelPrefix}.help`;
    labels[helpKey] = field.help;
    ui['ui:help'] = helpKey;
  }

  let schema: Record<string, unknown>;

  switch (field.kind) {
    case 'textarea':
      schema = {
        type: 'string',
        maxLength: field.maxLength ?? 1000,
        ...(field.minLength !== undefined ? { minLength: field.minLength } : {}),
      };
      ui['ui:widget'] = 'textarea';
      break;
    case 'number':
      schema = {
        type: 'number',
        ...(field.minimum !== undefined ? { minimum: field.minimum } : {}),
        ...(field.maximum !== undefined ? { maximum: field.maximum } : {}),
      };
      break;
    case 'integer':
      schema = {
        type: 'integer',
        ...(field.minimum !== undefined ? { minimum: field.minimum } : {}),
        ...(field.maximum !== undefined ? { maximum: field.maximum } : {}),
      };
      break;
    case 'boolean':
      schema = { type: 'boolean' };
      break;
    case 'date':
      schema = { type: 'string', format: 'date' };
      ui['ui:widget'] = 'date';
      break;
    case 'date-time':
      schema = { type: 'string', format: 'date-time' };
      break;
    case 'select':
      schema = {
        type: 'string',
        enum: field.enumValues && field.enumValues.length > 0 ? field.enumValues : ['option_1'],
      };
      ui['ui:widget'] = 'select';
      break;
    case 'relation':
      schema = {
        type: 'string',
        format: 'uuid',
        'x-relation': field.relation ?? { table: 'departments', column: 'id' },
      };
      break;
    case 'file':
      schema = {
        type: 'string',
        format: 'uuid',
        'x-file': field.file ?? {
          accept: ['application/pdf', 'image/png', 'image/jpeg'],
          maxSizeMb: 5,
        },
      };
      ui['ui:widget'] = 'fileUpload';
      break;
    case 'datasource':
      schema = {
        type: 'string',
        'x-datasource': field.datasource ?? {
          datasourceCode: 'ds01',
          valueField: 'value',
          labelField: 'label',
        },
      };
      ui['ui:widget'] = 'datasourceSelect';
      break;
    case 'text':
    default:
      schema = {
        type: 'string',
        maxLength: field.maxLength ?? 120,
        ...(field.minLength !== undefined ? { minLength: field.minLength } : {}),
      };
      break;
  }

  if (
    field.mask &&
    field.kind !== 'boolean' &&
    field.kind !== 'relation' &&
    field.kind !== 'file'
  ) {
    schema['x-mask'] = field.mask;
  }

  return { schema, ui };
}

export function normalizeWorkflowLevels(levels: readonly WorkflowLevel[]): WorkflowLevel[] {
  return levels.map((lvl, idx) => ({
    ...lvl,
    level: idx + 1,
  }));
}

export function reorderWorkflowLevels(
  levels: readonly WorkflowLevel[],
  fromIndex: number,
  toIndex: number,
): WorkflowLevel[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= levels.length ||
    toIndex >= levels.length ||
    fromIndex === toIndex
  ) {
    return normalizeWorkflowLevels(levels);
  }
  const next = [...levels];
  const [moved] = next.splice(fromIndex, 1);
  if (moved) {
    next.splice(toIndex, 0, moved);
  }
  return normalizeWorkflowLevels(next);
}

/**
 * Pure converter: FormBuilderModel -> canonical FormPackageInput.
 * Emits `ui:order` at root and inside every repeating group so drag-and-drop
 * order survives PostgreSQL jsonb storage and RJSF rendering.
 */
export function compileBuilderModelToPackage(
  model: FormBuilderModel,
  workflow?: WorkflowDefinition,
): FormPackageInput {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  const uiSchema: Record<string, unknown> = {
    'ui:order': model.fields.map((f) => f.key),
  };
  const enLabels: LabelBundle = { ...(model.labels?.en ?? {}) };
  enLabels['form.title'] = enLabels['form.title'] || model.name;

  for (const field of model.fields) {
    if (field.required) {
      required.push(field.key);
    }

    if (field.kind === 'group') {
      const labelKey = `field.${field.key}.label`;
      enLabels[labelKey] = field.label || field.key;

      const childProps: Record<string, unknown> = {};
      const childReq: string[] = [];
      const childUi: Record<string, unknown> = {
        'ui:order': (field.children ?? []).map((c) => c.key),
      };

      for (const child of field.children ?? []) {
        if (child.required) childReq.push(child.key);
        const compiledChild = compileScalarField(
          child,
          `field.${field.key}.${child.key}`,
          enLabels,
        );
        childProps[child.key] = compiledChild.schema;
        if (Object.keys(compiledChild.ui).length > 0) {
          childUi[child.key] = compiledChild.ui;
        }
      }

      properties[field.key] = {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          ...(childReq.length > 0 ? { required: childReq } : {}),
          properties: childProps,
        },
      };
      uiSchema[field.key] = {
        'ui:options': { orderable: true },
        items: childUi,
      };
    } else {
      const compiled = compileScalarField(field, `field.${field.key}`, enLabels);
      properties[field.key] = compiled.schema;
      if (Object.keys(compiled.ui).length > 0) {
        uiSchema[field.key] = compiled.ui;
      }
    }
  }

  const languages: SupportedLanguage[] =
    model.languages && model.languages.length > 0 ? model.languages : ['en'];

  const labelsOut: Partial<Record<SupportedLanguage, LabelBundle>> = {
    en: enLabels,
    ...(languages.includes('ta') && model.labels?.ta ? { ta: model.labels.ta } : {}),
    ...(languages.includes('hi') && model.labels?.hi ? { hi: model.labels.hi } : {}),
  };

  const effectiveWorkflow = workflow ?? model.workflow;
  const normalizedWorkflow =
    effectiveWorkflow && effectiveWorkflow.levels.length > 0
      ? { levels: normalizeWorkflowLevels(effectiveWorkflow.levels) }
      : undefined;

  return {
    manifest: {
      specVersion: '0.1.0',
      code: model.code,
      name: model.name,
      version: model.version,
      languages,
    },
    formSchema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      additionalProperties: false,
      ...(required.length > 0 ? { required } : {}),
      properties,
    },
    uiSchema,
    ...(normalizedWorkflow ? { workflow: normalizedWorkflow } : {}),
    labels: labelsOut,
  };
}

function orderedKeys(
  properties: Record<string, unknown>,
  uiSchema?: Record<string, unknown>,
): string[] {
  const propKeys = Object.keys(properties);
  const order = uiSchema?.['ui:order'];
  if (!Array.isArray(order)) return propKeys;

  const validOrder = order
    .map(String)
    .filter((k) => k !== '*' && Object.prototype.hasOwnProperty.call(properties, k));
  const seen = new Set(validOrder);
  const rest = propKeys.filter((k) => !seen.has(k));
  return [...validOrder, ...rest];
}

function parseScalarField(
  key: string,
  node: Record<string, unknown>,
  uiNode: Record<string, unknown> | undefined,
  requiredSet: Set<string>,
  labelPrefix: string,
  labels: LabelBundle,
  warnings: BuilderWarning[],
): BuilderField {
  if ('x-storage' in node) {
    warnings.push({
      path: `/properties/${key}/x-storage`,
      message: 'x-storage hints are preserved in raw JSON only',
    });
  }
  if ('pattern' in node) {
    warnings.push({
      path: `/properties/${key}/pattern`,
      message: 'Regex pattern constraints are edited in Raw JSON',
    });
  }

  let kind: BuilderFieldKind = 'text';
  if (node['x-relation']) {
    kind = 'relation';
  } else if (node['x-file']) {
    kind = 'file';
  } else if (node['x-datasource']) {
    kind = 'datasource';
  } else if (Array.isArray(node.enum)) {
    kind = 'select';
  } else if (node.type === 'integer') {
    kind = 'integer';
  } else if (node.type === 'number') {
    kind = 'number';
  } else if (node.type === 'boolean') {
    kind = 'boolean';
  } else if (node.format === 'date') {
    kind = 'date';
  } else if (node.format === 'date-time') {
    kind = 'date-time';
  } else if (uiNode?.['ui:widget'] === 'textarea') {
    kind = 'textarea';
  }

  const label = labels[`${labelPrefix}.label`] ?? key;
  const help = labels[`${labelPrefix}.help`];

  return {
    id: `fld_${key}`,
    key,
    kind,
    label,
    ...(help ? { help } : {}),
    required: requiredSet.has(key),
    ...(typeof node.maxLength === 'number' ? { maxLength: node.maxLength } : {}),
    ...(typeof node.minLength === 'number' ? { minLength: node.minLength } : {}),
    ...(typeof node.minimum === 'number' ? { minimum: node.minimum } : {}),
    ...(typeof node.maximum === 'number' ? { maximum: node.maximum } : {}),
    ...(Array.isArray(node.enum) ? { enumValues: node.enum.map(String) } : {}),
    ...(typeof node['x-mask'] === 'string' ? { mask: node['x-mask'] as XMaskHint } : {}),
    ...(node['x-relation'] ? { relation: node['x-relation'] as XRelationHint } : {}),
    ...(node['x-file'] ? { file: node['x-file'] as XFileHint } : {}),
    ...(node['x-datasource'] ? { datasource: node['x-datasource'] as XDatasourceHint } : {}),
  };
}

/**
 * Pure converter: canonical FormPackageInput -> FormBuilderModel.
 * Respects `ui:order` so drag-and-drop order is preserved across JSON round-trips.
 */
export function parsePackageToBuilderModel(raw: unknown): ParseBuilderResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Package must be a JSON object' };
  }
  const pkg = raw as Record<string, unknown>;
  const manifest = pkg.manifest as Record<string, unknown> | undefined;
  const formSchema = pkg.formSchema as Record<string, unknown> | undefined;
  const uiSchema = (pkg.uiSchema as Record<string, unknown> | undefined) ?? {};
  const allLabels = (pkg.labels as Partial<Record<SupportedLanguage, LabelBundle>> | undefined) ?? {};
  const labelsObj = allLabels.en ?? {};

  if (!manifest || !formSchema || typeof formSchema.properties !== 'object' || !formSchema.properties) {
    return { ok: false, error: 'Missing manifest or formSchema.properties' };
  }

  const languages = Array.isArray(manifest.languages)
    ? (manifest.languages as SupportedLanguage[])
    : (['en'] as SupportedLanguage[]);

  const warnings: BuilderWarning[] = [];
  if ('definitions' in formSchema) {
    warnings.push({
      path: '/definitions',
      message: 'Local $ref definitions are outside the visual builder and require Raw JSON mode',
    });
  }

  const props = formSchema.properties as Record<string, Record<string, unknown>>;
  const requiredSet = new Set(
    Array.isArray(formSchema.required) ? formSchema.required.map(String) : [],
  );

  const fields: BuilderField[] = [];
  for (const key of orderedKeys(props, uiSchema)) {
    const node = props[key];
    if (!node || typeof node !== 'object') continue;
    const uiNode = uiSchema[key] as Record<string, unknown> | undefined;

    if (node.type === 'array' && typeof node.items === 'object' && node.items !== null) {
      const items = node.items as Record<string, unknown>;
      const childProps = (items.properties ?? {}) as Record<string, Record<string, unknown>>;
      const childReq = new Set(Array.isArray(items.required) ? items.required.map(String) : []);
      const childUiRoot = (uiNode?.items as Record<string, unknown> | undefined) ?? {};

      const children = orderedKeys(childProps, childUiRoot).map((ck) =>
        parseScalarField(
          ck,
          childProps[ck]!,
          childUiRoot[ck] as Record<string, unknown> | undefined,
          childReq,
          `field.${key}.${ck}`,
          labelsObj,
          warnings,
        ),
      );

      fields.push({
        id: `fld_${key}`,
        key,
        kind: 'group',
        label: labelsObj[`field.${key}.label`] ?? key,
        required: requiredSet.has(key),
        children,
      });
    } else {
      fields.push(
        parseScalarField(key, node, uiNode, requiredSet, `field.${key}`, labelsObj, warnings),
      );
    }
  }

  const rawWorkflow = pkg.workflow as Record<string, unknown> | undefined;
  let parsedWorkflow: WorkflowDefinition | undefined;
  if (rawWorkflow && Array.isArray(rawWorkflow.levels) && rawWorkflow.levels.length > 0) {
    const levels: WorkflowLevel[] = rawWorkflow.levels
      .filter((l): l is Record<string, unknown> => typeof l === 'object' && l !== null)
      .map((l, idx) => ({
        level: idx + 1,
        name: typeof l.name === 'string' && l.name.trim() ? l.name : `Level ${idx + 1}`,
        designationCode: typeof l.designationCode === 'string' ? l.designationCode : 'CLERK',
        departmentScope:
          l.departmentScope === 'any_department' ? 'any_department' : 'submission_department',
      }));
    if (levels.length > 0) {
      parsedWorkflow = { levels: normalizeWorkflowLevels(levels) };
    }
  }

  return {
    ok: true,
    warnings,
    model: {
      code: String(manifest.code ?? 'form01'),
      name: String(manifest.name ?? 'Untitled Form'),
      version: Number(manifest.version ?? 1),
      languages,
      labels: allLabels,
      ...(parsedWorkflow ? { workflow: parsedWorkflow } : {}),
      fields,
    },
  };
}
