import Form, { type FormProps } from '@rjsf/core';
import {
  getSubmitButtonOptions,
  type ArrayFieldTemplateProps,
  type BaseInputTemplateProps,
  type FieldTemplateProps,
  type ObjectFieldTemplateProps,
  type SubmitButtonProps,
  type WidgetProps,
} from '@rjsf/utils';
import { AlertCircle } from 'lucide-react';
import { DatasourceSelectWidget, FileUploadWidget } from './RjsfWidgets';

const INPUT_BASE =
  'w-full rounded-lg border bg-white px-3 py-2 text-sm text-[#151A33] placeholder:text-[#626C8C] transition-colors focus:outline-none focus:ring-2';
const INPUT_VALID =
  'border-[#D5DBEC] hover:border-[#4A5473] focus:border-[#5B3FD6] focus:ring-[#5B3FD6]/25';
const INPUT_ERROR =
  'border-[#C2272E] hover:border-[#8F1D1D] focus:border-[#C2272E] focus:ring-[#C2272E]/20';

function TailwindBaseInputTemplate(props: BaseInputTemplateProps) {
  const {
    id,
    value,
    readonly,
    disabled,
    autofocus,
    onBlur,
    onFocus,
    onChange,
    options,
    schema,
    type,
    placeholder,
    rawErrors,
  } = props;

  const inputType =
    (options.inputType as string | undefined) ??
    type ??
    (schema.type === 'number' || schema.type === 'integer' ? 'number' : 'text');
  const hasErrors = Boolean(rawErrors && rawErrors.length > 0);

  return (
    <input
      id={id}
      type={inputType}
      value={value ?? ''}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readonly}
      autoFocus={autofocus}
      step={schema.type === 'integer' ? 1 : schema.multipleOf}
      min={typeof schema.minimum === 'number' ? schema.minimum : undefined}
      max={typeof schema.maximum === 'number' ? schema.maximum : undefined}
      className={`${INPUT_BASE} ${hasErrors ? INPUT_ERROR : INPUT_VALID} disabled:cursor-not-allowed disabled:bg-[#F2F4FB]`}
      onChange={(e) => onChange(e.target.value === '' ? options.emptyValue : e.target.value)}
      onBlur={(e) => onBlur(id, e.target.value)}
      onFocus={(e) => onFocus(id, e.target.value)}
    />
  );
}

function TailwindTextareaWidget(props: WidgetProps) {
  const {
    id,
    value,
    disabled,
    readonly,
    autofocus,
    placeholder,
    options,
    rawErrors,
    onChange,
    onBlur,
    onFocus,
  } = props;
  const hasErrors = Boolean(rawErrors && rawErrors.length > 0);

  return (
    <textarea
      id={id}
      rows={(options.rows as number | undefined) ?? 3}
      value={typeof value === 'string' ? value : ''}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readonly}
      autoFocus={autofocus}
      className={`${INPUT_BASE} ${hasErrors ? INPUT_ERROR : INPUT_VALID} disabled:cursor-not-allowed disabled:bg-[#F2F4FB]`}
      onChange={(e) => onChange(e.target.value === '' ? options.emptyValue : e.target.value)}
      onBlur={(e) => onBlur(id, e.target.value)}
      onFocus={(e) => onFocus(id, e.target.value)}
    />
  );
}

function TailwindSelectWidget(props: WidgetProps) {
  const {
    id,
    value,
    disabled,
    readonly,
    autofocus,
    placeholder,
    options,
    rawErrors,
    onChange,
    onBlur,
    onFocus,
  } = props;
  const enumOptions = (options.enumOptions ?? []) as Array<{ value: unknown; label: string }>;
  const enumDisabled = (options.enumDisabled ?? []) as unknown[];
  const hasErrors = Boolean(rawErrors && rawErrors.length > 0);

  return (
    <select
      id={id}
      value={value !== undefined && value !== null ? String(value) : ''}
      disabled={disabled || readonly}
      autoFocus={autofocus}
      className={`${INPUT_BASE} ${hasErrors ? INPUT_ERROR : INPUT_VALID} disabled:cursor-not-allowed disabled:bg-[#F2F4FB]`}
      onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      onBlur={(e) => onBlur(id, e.target.value)}
      onFocus={(e) => onFocus(id, e.target.value)}
    >
      <option value="">{placeholder || '-- Select --'}</option>
      {enumOptions.map((opt) => (
        <option
          key={String(opt.value)}
          value={String(opt.value)}
          disabled={enumDisabled.includes(opt.value)}
        >
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function TailwindCheckboxWidget(props: WidgetProps) {
  const { id, value, disabled, readonly, label, required, onChange } = props;
  return (
    <label
      htmlFor={id}
      className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[#151A33]"
    >
      <input
        id={id}
        type="checkbox"
        checked={Boolean(value)}
        disabled={disabled || readonly}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-[#D5DBEC] accent-[#5B3FD6] focus:ring-2 focus:ring-[#5B3FD6]/25"
      />
      <span>
        {label}
        {required ? (
          <span className="ml-1 text-[#C2272E]" aria-hidden="true">
            *
          </span>
        ) : null}
      </span>
    </label>
  );
}

function TailwindFieldTemplate(props: FieldTemplateProps) {
  const {
    id,
    label,
    required,
    displayLabel,
    hidden,
    rawDescription,
    rawErrors,
    help,
    children,
  } = props;

  if (hidden) {
    return <div className="hidden">{children}</div>;
  }

  return (
    <div className="mb-4">
      {displayLabel && label ? (
        <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-[#151A33]">
          {label}
          {required ? (
            <span className="ml-1 text-[#C2272E]" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {rawDescription ? <p className="mt-1 text-xs text-[#626C8C]">{rawDescription}</p> : null}
      {rawErrors && rawErrors.length > 0 ? (
        <ul className="mt-1.5 space-y-1 text-xs font-medium text-[#C2272E]" role="alert">
          {rawErrors.map((err, i) => (
            <li key={i} className="flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{err}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {help}
    </div>
  );
}

function TailwindObjectFieldTemplate(props: ObjectFieldTemplateProps) {
  const { title, description, properties, idSchema } = props;
  const isRoot = idSchema.$id === 'root';

  return (
    <div
      className={
        isRoot
          ? 'space-y-1'
          : 'space-y-1 rounded-lg border border-[#D5DBEC] bg-[#FCFCFF] p-4'
      }
    >
      {!isRoot && title ? (
        <h3 className="mb-2 text-sm font-semibold text-[#151A33]">{title}</h3>
      ) : null}
      {!isRoot && description ? (
        <p className="mb-3 text-xs text-[#626C8C]">{description}</p>
      ) : null}
      {properties.map((element) => (
        <div key={element.name}>{element.content}</div>
      ))}
    </div>
  );
}

function TailwindArrayFieldTemplate(props: ArrayFieldTemplateProps) {
  const { title, items, canAdd, onAddClick, disabled, readonly } = props;
  return (
    <div className="space-y-3 rounded-lg border border-[#D5DBEC] bg-[#FCFCFF] p-4">
      {title ? <div className="text-sm font-semibold text-[#151A33]">{title}</div> : null}
      <div className="space-y-3">
        {items.map((element) => (
          <div
            key={element.key}
            className="rounded-lg border border-[#D5DBEC] bg-white p-3"
          >
            <div>{element.children}</div>
            {element.hasRemove && !disabled && !readonly ? (
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={element.onDropIndexClick(element.index)}
                  className="rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] px-2.5 py-1 text-xs font-semibold text-[#8F1D1D] hover:bg-[#FDECEC]/80"
                >
                  Remove
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {canAdd && !disabled && !readonly ? (
        <button
          type="button"
          onClick={onAddClick}
          className="rounded-lg border border-[#D5DBEC] bg-white px-3 py-1.5 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
        >
          + Add Item
        </button>
      ) : null}
    </div>
  );
}

function TailwindSubmitButton(props: SubmitButtonProps) {
  const { uiSchema } = props;
  const { submitText, norender, props: submitButtonProps } = getSubmitButtonOptions(uiSchema);
  if (norender) return null;
  return (
    <button
      type="submit"
      {...submitButtonProps}
      className="h-10 rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/30 disabled:opacity-50"
    >
      {submitText}
    </button>
  );
}

export const RJSF_TAILWIND_TEMPLATES: FormProps['templates'] = {
  BaseInputTemplate: TailwindBaseInputTemplate,
  FieldTemplate: TailwindFieldTemplate,
  ObjectFieldTemplate: TailwindObjectFieldTemplate,
  ArrayFieldTemplate: TailwindArrayFieldTemplate,
  ButtonTemplates: {
    SubmitButton: TailwindSubmitButton,
  },
};

export const RJSF_TAILWIND_WIDGETS: FormProps['widgets'] = {
  TextareaWidget: TailwindTextareaWidget,
  SelectWidget: TailwindSelectWidget,
  CheckboxWidget: TailwindCheckboxWidget,
  fileUpload: FileUploadWidget,
  datasourceSelect: DatasourceSelectWidget,
};

export function StyledRjsfForm(props: FormProps) {
  return (
    <Form
      {...props}
      templates={{ ...RJSF_TAILWIND_TEMPLATES, ...props.templates }}
      widgets={{ ...RJSF_TAILWIND_WIDGETS, ...props.widgets }}
    />
  );
}
