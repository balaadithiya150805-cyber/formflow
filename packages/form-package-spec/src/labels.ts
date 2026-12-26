import type { PackageError } from './types.js';

export const SUPPORTED_LANGUAGES = ['en', 'ta', 'hi'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/**
 * Pure single-source-of-truth extractor for all label keys required by a form.
 * Reused across @formflow/schema-compiler, apps/api, and apps/web Form Studio.
 */
export function extractRequiredLabelKeys(
  formSchema: Record<string, unknown>,
  uiSchema?: Record<string, unknown>,
): string[] {
  const keys: string[] = ['form.title'];
  const props = formSchema.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props || typeof props !== 'object') return keys;

  for (const [key, prop] of Object.entries(props)) {
    keys.push(`field.${key}.label`);
    const uiNode = uiSchema?.[key] as Record<string, unknown> | undefined;
    if (typeof uiNode?.['ui:help'] === 'string') {
      keys.push(`field.${key}.help`);
    }

    if (prop && prop.type === 'array' && typeof prop.items === 'object' && prop.items !== null) {
      const items = prop.items as Record<string, unknown>;
      const childProps = items.properties as Record<string, Record<string, unknown>> | undefined;
      const childUiRoot = (uiNode?.items as Record<string, unknown> | undefined) ?? {};
      if (childProps && typeof childProps === 'object') {
        for (const ck of Object.keys(childProps)) {
          keys.push(`field.${key}.${ck}.label`);
          const childUi = childUiRoot[ck] as Record<string, unknown> | undefined;
          if (typeof childUi?.['ui:help'] === 'string') {
            keys.push(`field.${key}.${ck}.help`);
          }
        }
      }
    }
  }

  return keys;
}

/**
 * Validates label bundle coverage for declared languages.
 * Always rejects whitespace-only values in any language (including 'en').
 * Missing 'en' keys are only permitted when allowAutoEnglish is true (en-only MVP-A compatibility).
 */
export function validateLabelCoverage(params: {
  languages: readonly SupportedLanguage[];
  requiredKeys: readonly string[];
  labels: Partial<Record<SupportedLanguage, Record<string, string>>> | undefined;
  allowAutoEnglish?: boolean;
}): PackageError[] {
  const errors: PackageError[] = [];
  const labelsMap = params.labels ?? {};

  // Reject whitespace-only values in any provided language bundle
  for (const lang of SUPPORTED_LANGUAGES) {
    const bundle = labelsMap[lang];
    if (!bundle) continue;
    for (const [k, v] of Object.entries(bundle)) {
      if (typeof v !== 'string' || v.trim().length === 0) {
        errors.push({
          code: 'E_MISSING_LABEL_KEY',
          path: `/labels/${lang}/${k}`,
          message: `Label '${k}' in '${lang}' must be a non-empty string`,
        });
      }
    }
  }

  const isEnOnly = params.languages.length === 1 && params.languages[0] === 'en';

  for (const lang of params.languages) {
    if (lang === 'en' && isEnOnly && params.allowAutoEnglish) {
      continue;
    }
    const bundle = labelsMap[lang] ?? {};
    for (const key of params.requiredKeys) {
      const val = bundle[key];
      if (typeof val !== 'string' || val.trim().length === 0) {
        errors.push({
          code: 'E_MISSING_LABEL_KEY',
          path: `/labels/${lang}/${key}`,
          message: `Missing or blank translation for '${key}' in '${lang}'`,
        });
      }
    }
  }

  return errors;
}
