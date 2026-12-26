import AjvModule, { type Ajv as AjvInstance, type ErrorObject } from 'ajv';
import addFormatsModule from 'ajv-formats';
import {
  REGISTERED_X_KEYWORDS,
  formPackageInputSchema,
  type FormPackageInput,
  type PackageError,
} from '@formflow/form-package-spec';

type AjvCtor = new (opts?: Record<string, unknown>) => AjvInstance;
type AddFormatsFn = (ajv: AjvInstance) => AjvInstance;

const Ajv =
  (AjvModule as unknown as { default?: AjvCtor }).default ??
  (AjvModule as unknown as AjvCtor);
const addFormats =
  (addFormatsModule as unknown as { default?: AddFormatsFn }).default ??
  (addFormatsModule as unknown as AddFormatsFn);

function createStrictAjv() {
  const ajv = new Ajv({
    allErrors: true,
    strict: true,
    validateSchema: true,
  });
  addFormats(ajv);
  for (const kw of REGISTERED_X_KEYWORDS) {
    ajv.addKeyword(kw);
  }
  return ajv;
}

export type ValidateResult =
  | { ok: true; pkg: FormPackageInput }
  | { ok: false; errors: PackageError[] };

export function validatePackageStructure(raw: unknown): ValidateResult {
  const parsed = formPackageInputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        code: 'E_PACKAGE_SCHEMA',
        path: '/' + issue.path.join('/'),
        message: issue.message,
      })),
    };
  }

  const ajv = createStrictAjv();
  const validSchema = ajv.validateSchema(parsed.data.formSchema);
  if (!validSchema && ajv.errors) {
    return {
      ok: false,
      errors: ajv.errors.map((err: ErrorObject) => ({
        code: 'E_JSON_SCHEMA_INVALID',
        path: err.instancePath || '/',
        message: err.message ?? 'Invalid JSON Schema draft-07',
      })),
    };
  }

  return { ok: true, pkg: parsed.data };
}
