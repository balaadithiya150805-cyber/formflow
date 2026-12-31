import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const FORM_PACKAGE_SPEC_VERSION = '0.1.0' as const;
const FORM_CODE_REGEX = /^[a-z0-9]{1,12}$/;
const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,40}$/;

export type BuilderFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'dropdown'
  | 'checkbox';

export interface BuilderField {
  id: string;
  label: string;
  type: BuilderFieldType;
  key: string;
  keyTouched?: boolean;
  required: boolean;
  choices: string[];
  maxLength?: number | '';
  hideAfterSending?: boolean;
  minimum?: number | '';
  maximum?: number | '';
}

export type ApprovalCondition = 'always' | 'high_value' | 'manual_review';

export interface BuilderApprovalLevel {
  id: string;
  name: string;
  designationCodes: string[];
  condition: ApprovalCondition;
  dueDays?: number | '';
}

export interface BuilderFormInput {
  name: string;
  code: string;
  version: number;
  fields: BuilderField[];
  levels: BuilderApprovalLevel[];
}

export interface PackageManifestFile {
  specVersion: '0.1.0';
  code: string;
  name: string;
  version: number;
  languages: ['en'];
  generatedAt: string;
  files: string[];
}

export interface PackageWorkflowLevel {
  level: number;
  name: string;
  designationCode: string;
  departmentScope: 'submission_department' | 'any_department';
  dueDays?: number;
  condition?: ApprovalCondition;
}

export interface PackageWorkflowFile {
  levels: PackageWorkflowLevel[];
}

export interface GeneratedPackageFiles {
  manifest: PackageManifestFile;
  formSchema: Record<string, unknown>;
  workflow: PackageWorkflowFile;
  labelsEn: Record<string, string>;
}

export interface ValidationIssue {
  file: string;
  message: string;
}

export const PACKAGE_FILE_PATHS = [
  'manifest.json',
  'form.schema.json',
  'workflow.json',
  'labels/en.json',
] as const;

export function slugifyFormCode(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  return cleaned || '';
}

export function normalizeFormCode(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
}

export function toFieldKey(label: string, fallbackIndex = 1): string {
  const raw = label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  let key = raw;
  if (!key) {
    key = `field_${fallbackIndex}`;
  } else if (!/^[a-z]/.test(key)) {
    key = `f_${key}`;
  }
  return key.slice(0, 41).replace(/_+$/g, '') || `field_${fallbackIndex}`;
}

export function ensureUniqueFieldKey(baseKey: string, used: Set<string>): string {
  const sanitized = baseKey.slice(0, 41);
  if (!used.has(sanitized)) return sanitized;
  let suffix = 2;
  while (suffix < 999) {
    const candidate = `${sanitized.slice(0, 38)}_${suffix}`;
    if (!used.has(candidate)) return candidate;
    suffix += 1;
  }
  return `${sanitized.slice(0, 35)}_${Date.now().toString().slice(-5)}`;
}

export function buildPackageFiles(input: BuilderFormInput): GeneratedPackageFiles {
  const code = normalizeFormCode(input.code) || slugifyFormCode(input.name) || 'form1';
  const name = input.name.trim() || 'Untitled Form';
  const version = Number.isInteger(input.version) && input.version >= 1 ? input.version : 1;

  const properties: Record<string, Record<string, unknown>> = {};
  const required: string[] = [];
  const labelsEn: Record<string, string> = {
    'form.title': name,
  };
  const usedKeys = new Set<string>();

  input.fields.forEach((field, idx) => {
    const rawKey = field.key.trim() || toFieldKey(field.label, idx + 1);
    const safeKey = ensureUniqueFieldKey(
      FIELD_KEY_REGEX.test(rawKey) ? rawKey : toFieldKey(rawKey, idx + 1),
      usedKeys,
    );
    usedKeys.add(safeKey);

    const fieldLabel = field.label.trim() || `Field ${idx + 1}`;
    labelsEn[`field.${safeKey}.label`] = fieldLabel;

    let schemaProp: Record<string, unknown>;
    switch (field.type) {
      case 'textarea':
        schemaProp = {
          type: 'string',
          title: fieldLabel,
        };
        if (typeof field.maxLength === 'number' && field.maxLength > 0) {
          schemaProp.maxLength = Math.floor(field.maxLength);
        }
        if (field.hideAfterSending) {
          schemaProp['x-mask'] = 'full';
        }
        break;
      case 'number':
        schemaProp = {
          type: 'number',
          title: fieldLabel,
        };
        if (typeof field.minimum === 'number' && Number.isFinite(field.minimum)) {
          schemaProp.minimum = field.minimum;
        }
        if (typeof field.maximum === 'number' && Number.isFinite(field.maximum)) {
          schemaProp.maximum = field.maximum;
        }
        break;
      case 'date':
        schemaProp = {
          type: 'string',
          format: 'date',
          title: fieldLabel,
        };
        break;
      case 'dropdown': {
        const cleanChoices = field.choices
          .map((c) => c.trim())
          .filter((c) => c.length > 0);
        const enumValues = cleanChoices.length > 0 ? cleanChoices : ['Option 1'];
        schemaProp = {
          type: 'string',
          title: fieldLabel,
          enum: enumValues,
        };
        enumValues.forEach((choice, cIdx) => {
          labelsEn[`field.${safeKey}.option.${cIdx + 1}`] = choice;
        });
        break;
      }
      case 'checkbox':
        schemaProp = {
          type: 'boolean',
          title: fieldLabel,
        };
        break;
      case 'text':
      default:
        schemaProp = {
          type: 'string',
          title: fieldLabel,
        };
        if (typeof field.maxLength === 'number' && field.maxLength > 0) {
          schemaProp.maxLength = Math.floor(field.maxLength);
        }
        if (field.hideAfterSending) {
          schemaProp['x-mask'] = 'full';
        }
        break;
    }

    properties[safeKey] = schemaProp;
    if (field.required) {
      required.push(safeKey);
    }
  });

  const formSchema: Record<string, unknown> = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: name,
    type: 'object',
    additionalProperties: false,
    ...(required.length > 0 ? { required } : {}),
    properties,
  };

  const levels: PackageWorkflowLevel[] = input.levels.map((lvl, idx) => {
    const primaryDesignation =
      lvl.designationCodes.find((d) => d.trim().length > 0)?.trim() || 'L1_OFFICER';
    const out: PackageWorkflowLevel = {
      level: idx + 1,
      name: lvl.name.trim() || `Level ${idx + 1}`,
      designationCode: primaryDesignation,
      departmentScope: 'submission_department',
      condition: lvl.condition || 'always',
    };
    if (typeof lvl.dueDays === 'number' && lvl.dueDays > 0) {
      out.dueDays = Math.floor(lvl.dueDays);
    }
    return out;
  });

  const manifest: PackageManifestFile = {
    specVersion: FORM_PACKAGE_SPEC_VERSION,
    code,
    name,
    version,
    languages: ['en'],
    generatedAt: new Date().toISOString(),
    files: [...PACKAGE_FILE_PATHS],
  };

  return {
    manifest,
    formSchema,
    workflow: { levels },
    labelsEn,
  };
}

export function buildPreviewUiSchema(
  bundle: GeneratedPackageFiles,
): Record<string, unknown> {
  const props = (bundle.formSchema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const uiSchema: Record<string, unknown> = {};
  const order = Object.keys(props);
  if (order.length > 0) {
    uiSchema['ui:order'] = order;
  }
  for (const [key, prop] of Object.entries(props)) {
    if (
      prop.type === 'string' &&
      !Array.isArray(prop.enum) &&
      prop.format !== 'date' &&
      typeof prop.maxLength === 'number' &&
      prop.maxLength >= 250
    ) {
      uiSchema[key] = { 'ui:widget': 'textarea' };
    }
  }
  return uiSchema;
}

export function validatePackageBundle(bundle: GeneratedPackageFiles): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!bundle.manifest || typeof bundle.manifest !== 'object') {
    issues.push({ file: 'manifest.json', message: 'manifest.json is missing or invalid.' });
  } else {
    if (!bundle.manifest.name || bundle.manifest.name.trim().length === 0) {
      issues.push({ file: 'manifest.json', message: 'Form name is required.' });
    }
    if (!FORM_CODE_REGEX.test(bundle.manifest.code ?? '')) {
      issues.push({
        file: 'manifest.json',
        message: 'Short code must be 1 to 12 lowercase letters or numbers (a-z, 0-9).',
      });
    }
    if (!Number.isInteger(bundle.manifest.version) || bundle.manifest.version < 1) {
      issues.push({
        file: 'manifest.json',
        message: 'Version number must be a whole number starting at 1.',
      });
    }
  }

  if (!bundle.formSchema || typeof bundle.formSchema !== 'object') {
    issues.push({ file: 'form.schema.json', message: 'form.schema.json is missing or invalid.' });
  } else {
    if (bundle.formSchema.type !== 'object') {
      issues.push({
        file: 'form.schema.json',
        message: 'Root schema "type" must be "object".',
      });
    }
    const props = bundle.formSchema.properties as Record<string, Record<string, unknown>> | undefined;
    if (!props || typeof props !== 'object' || Object.keys(props).length === 0) {
      issues.push({
        file: 'form.schema.json',
        message: 'Add at least one field to the form.',
      });
    } else {
      for (const [key, prop] of Object.entries(props)) {
        if (!FIELD_KEY_REGEX.test(key)) {
          issues.push({
            file: 'form.schema.json',
            message: `Field key "${key}" must start with a lowercase letter and use only a-z, 0-9, and underscores.`,
          });
        }
        if (prop.type === 'string' && Array.isArray(prop.enum)) {
          if (prop.enum.length === 0) {
            issues.push({
              file: 'form.schema.json',
              message: `Dropdown field "${key}" must have at least one choice.`,
            });
          }
        }
        if (
          typeof prop.minimum === 'number' &&
          typeof prop.maximum === 'number' &&
          prop.minimum > prop.maximum
        ) {
          issues.push({
            file: 'form.schema.json',
            message: `Field "${key}" minimum cannot be greater than maximum.`,
          });
        }
      }
    }
  }

  if (bundle.workflow?.levels && bundle.workflow.levels.length > 0) {
    bundle.workflow.levels.forEach((lvl, idx) => {
      if (!lvl.name || lvl.name.trim().length === 0) {
        issues.push({
          file: 'workflow.json',
          message: `Approval level ${idx + 1} needs a name.`,
        });
      }
      if (!lvl.designationCode || lvl.designationCode.trim().length === 0) {
        issues.push({
          file: 'workflow.json',
          message: `Approval level ${idx + 1} needs an approver designation.`,
        });
      }
    });
  }

  if (!bundle.labelsEn || typeof bundle.labelsEn !== 'object') {
    issues.push({ file: 'labels/en.json', message: 'labels/en.json is missing or invalid.' });
  } else if (!bundle.labelsEn['form.title']?.trim()) {
    issues.push({ file: 'labels/en.json', message: 'Missing "form.title" label.' });
  }

  return issues;
}

/**
 * Converts a generated/parsed 4-file package into the strict payload accepted by
 * POST /api/v1/hub/preview and POST /api/v1/hub/publish.
 */
export function toPublishableFormPackage(
  bundle: GeneratedPackageFiles,
): Record<string, unknown> {
  const manifest = {
    specVersion: '0.1.0',
    code: bundle.manifest.code,
    name: bundle.manifest.name,
    version: bundle.manifest.version,
    languages: ['en'],
  };

  const payload: Record<string, unknown> = {
    manifest,
    formSchema: bundle.formSchema,
    uiSchema: buildPreviewUiSchema(bundle),
    labels: {
      en: bundle.labelsEn,
    },
  };

  if (bundle.workflow?.levels && bundle.workflow.levels.length > 0) {
    payload.workflow = {
      levels: bundle.workflow.levels.map((lvl, idx) => ({
        level: idx + 1,
        name: lvl.name,
        designationCode: lvl.designationCode,
        departmentScope: lvl.departmentScope ?? 'submission_department',
      })),
    };
  }

  return payload;
}

export function createPackageZip(bundle: GeneratedPackageFiles): Uint8Array {
  return zipSync({
    'manifest.json': strToU8(JSON.stringify(bundle.manifest, null, 2)),
    'form.schema.json': strToU8(JSON.stringify(bundle.formSchema, null, 2)),
    'workflow.json': strToU8(JSON.stringify(bundle.workflow, null, 2)),
    'labels/en.json': strToU8(JSON.stringify(bundle.labelsEn, null, 2)),
  });
}

export function getPackageZipFilename(bundle: GeneratedPackageFiles): string {
  const safeCode = normalizeFormCode(bundle.manifest.code) || 'form';
  const version = Number.isInteger(bundle.manifest.version) ? bundle.manifest.version : 1;
  return `${safeCode}-v${version}.zip`;
}

function findZipEntry(
  files: Record<string, Uint8Array>,
  targetPath: string,
): Uint8Array | undefined {
  if (files[targetPath]) return files[targetPath];
  const normalizedTarget = targetPath.toLowerCase();
  for (const [entryName, bytes] of Object.entries(files)) {
    const clean = entryName.replace(/\\/g, '/').toLowerCase();
    if (clean === normalizedTarget || clean.endsWith(`/${normalizedTarget}`)) {
      return bytes;
    }
  }
  return undefined;
}

function parseJsonEntry<T>(
  files: Record<string, Uint8Array>,
  path: string,
): { ok: true; data: T } | { ok: false; error: string } {
  const bytes = findZipEntry(files, path);
  if (!bytes) {
    return { ok: false, error: `Missing required file: ${path}` };
  }
  try {
    const text = strFromU8(bytes);
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, error: `Invalid JSON syntax inside ${path}` };
  }
}

export function parsePackageZip(
  zipBytes: Uint8Array,
): { ok: true; bundle: GeneratedPackageFiles } | { ok: false; issues: ValidationIssue[] } {
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(zipBytes);
  } catch {
    return {
      ok: false,
      issues: [{ file: 'package.zip', message: 'Could not read the ZIP archive. Please upload a valid .zip file.' }],
    };
  }

  const issues: ValidationIssue[] = [];
  const manifestRes = parseJsonEntry<PackageManifestFile>(extracted, 'manifest.json');
  if (!manifestRes.ok) issues.push({ file: 'manifest.json', message: manifestRes.error });

  const schemaRes = parseJsonEntry<Record<string, unknown>>(extracted, 'form.schema.json');
  if (!schemaRes.ok) issues.push({ file: 'form.schema.json', message: schemaRes.error });

  const workflowRes = parseJsonEntry<PackageWorkflowFile>(extracted, 'workflow.json');
  if (!workflowRes.ok) issues.push({ file: 'workflow.json', message: workflowRes.error });

  const labelsRes = parseJsonEntry<Record<string, string>>(extracted, 'labels/en.json');
  if (!labelsRes.ok) issues.push({ file: 'labels/en.json', message: labelsRes.error });

  if (!manifestRes.ok || !schemaRes.ok || !workflowRes.ok || !labelsRes.ok) {
    return { ok: false, issues };
  }

  const bundle: GeneratedPackageFiles = {
    manifest: manifestRes.data,
    formSchema: schemaRes.data,
    workflow: workflowRes.data,
    labelsEn: labelsRes.data,
  };

  const validationIssues = validatePackageBundle(bundle);
  if (validationIssues.length > 0) {
    return { ok: false, issues: validationIssues };
  }

  return { ok: true, bundle };
}

export function parseStandaloneSchemaJson(
  jsonText: string,
  filename: string,
): { ok: true; bundle: GeneratedPackageFiles } | { ok: false; issues: ValidationIssue[] } {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      issues: [{ file: filename, message: 'Invalid JSON syntax in the uploaded schema file.' }],
    };
  }

  // If the uploaded JSON is already a full Form Package object, normalize it directly
  if (parsed.manifest && parsed.formSchema) {
    const m = parsed.manifest as Partial<PackageManifestFile>;
    const fs = parsed.formSchema as Record<string, unknown>;
    const wf = (parsed.workflow as PackageWorkflowFile | undefined) ?? { levels: [] };
    const lbls = (parsed.labels as { en?: Record<string, string> } | undefined)?.en ?? {
      'form.title': String(m.name ?? fs.title ?? 'Imported Form'),
    };
    const bundle: GeneratedPackageFiles = {
      manifest: {
        specVersion: '0.1.0',
        code: normalizeFormCode(String(m.code ?? '')),
        name: String(m.name ?? fs.title ?? 'Imported Form'),
        version: typeof m.version === 'number' && m.version >= 1 ? Math.floor(m.version) : 1,
        languages: ['en'],
        generatedAt: m.generatedAt ?? new Date().toISOString(),
        files: [...PACKAGE_FILE_PATHS],
      },
      formSchema: fs,
      workflow: wf,
      labelsEn: lbls,
    };
    const issues = validatePackageBundle(bundle);
    return issues.length > 0 ? { ok: false, issues } : { ok: true, bundle };
  }

  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim()
      : filename.replace(/\.json$/i, '') || 'Imported Form';
  const code = slugifyFormCode(title) || 'impform';
  const props = (parsed.properties ?? {}) as Record<string, Record<string, unknown>>;
  const labelsEn: Record<string, string> = { 'form.title': title };
  for (const [key, prop] of Object.entries(props)) {
    labelsEn[`field.${key}.label`] =
      typeof prop.title === 'string' && prop.title.trim() ? prop.title.trim() : key;
  }

  const bundle: GeneratedPackageFiles = {
    manifest: {
      specVersion: '0.1.0',
      code,
      name: title,
      version: 1,
      languages: ['en'],
      generatedAt: new Date().toISOString(),
      files: [...PACKAGE_FILE_PATHS],
    },
    formSchema: parsed,
    workflow: {
      levels: [
        {
          level: 1,
          name: 'Level 1 Review',
          designationCode: 'L1_OFFICER',
          departmentScope: 'submission_department',
          condition: 'always',
        },
      ],
    },
    labelsEn,
  };

  const issues = validatePackageBundle(bundle);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, bundle };
}
