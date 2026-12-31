import type {
  LabelBundle,
  SupportedLanguage,
  WorkflowDefinition,
  XDatasourceHint,
  XFileHint,
  XMaskHint,
  XRelationHint,
} from '@formflow/form-package-spec';

export const BUILDER_FIELD_KINDS = [
  'text',
  'textarea',
  'number',
  'integer',
  'boolean',
  'date',
  'date-time',
  'select',
  'relation',
  'file',
  'datasource',
  'group',
] as const;

export type BuilderFieldKind = (typeof BUILDER_FIELD_KINDS)[number];

export interface BuilderField {
  id: string;
  key: string;
  kind: BuilderFieldKind;
  label: string;
  help?: string;
  required: boolean;
  maxLength?: number;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  enumValues?: string[];
  mask?: XMaskHint;
  relation?: XRelationHint;
  file?: XFileHint;
  datasource?: XDatasourceHint;
  children?: BuilderField[];
}

export interface FormBuilderModel {
  code: string;
  name: string;
  version: number;
  languages?: SupportedLanguage[];
  labels?: Partial<Record<SupportedLanguage, LabelBundle>>;
  workflow?: WorkflowDefinition;
  fields: BuilderField[];
}

export interface BuilderWarning {
  path: string;
  message: string;
}

export type ParseBuilderResult =
  | { ok: true; model: FormBuilderModel; warnings: BuilderWarning[] }
  | { ok: false; error: string };
