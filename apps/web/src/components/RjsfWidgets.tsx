import { useEffect, useState } from 'react';
import type { WidgetProps } from '@rjsf/utils';
import { useTranslation } from 'react-i18next';
import { apiFetch, getAccessToken } from '../lib/api';

export function FileUploadWidget(props: WidgetProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const formCode =
    typeof (props.formContext as Record<string, unknown> | undefined)?.formCode === 'string'
      ? String((props.formContext as Record<string, unknown>).formCode)
      : '';
  const fieldKey = props.name;

  async function handleFileChange(file: File | null) {
    if (!file || !formCode) return;
    setBusy(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('formCode', formCode);
      formData.append('fieldKey', fieldKey);

      const token = getAccessToken();
      const res = await fetch('/api/v1/attachments/upload', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
        body: formData,
      });
      const body = (await res.json()) as { id?: string; original_filename?: string; message?: string };
      if (!res.ok || !body.id) {
        throw new Error(body.message ?? t('app.errorFallback'));
      }
      setUploadedName(body.original_filename ?? file.name);
      props.onChange(body.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('app.errorFallback'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1 text-xs">
      <input
        id={props.id}
        type="file"
        disabled={props.disabled || props.readonly || busy || !formCode}
        onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
        className="block w-full border border-border bg-bg p-1.5"
      />
      {busy ? <p className="text-text-muted">{t('forms.uploadingFile')}</p> : null}
      {uploadedName ? (
        <p className="text-success">{t('forms.uploadedFile', { name: uploadedName })}</p>
      ) : props.value ? (
        <p className="font-mono text-text-muted">{String(props.value)}</p>
      ) : null}
      {error ? (
        <p className="text-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function DatasourceSelectWidget(props: WidgetProps) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [loading, setLoading] = useState(false);

  const dsHint = (props.schema as Record<string, unknown>)['x-datasource'] as
    | { datasourceCode?: string }
    | undefined;
  const dsCode = dsHint?.datasourceCode ?? '';

  useEffect(() => {
    if (!dsCode) return;
    let cancelled = false;
    setLoading(true);
    void apiFetch<{ options: Array<{ value: string; label: string }> }>(
      `/api/v1/datasources/${dsCode}/options`,
    )
      .then((res) => {
        if (!cancelled) setOptions(res.options);
      })
      .catch(() => {
        if (!cancelled) setOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dsCode]);

  return (
    <select
      id={props.id}
      value={typeof props.value === 'string' ? props.value : ''}
      disabled={props.disabled || props.readonly || loading}
      onChange={(e) => props.onChange(e.target.value || undefined)}
      className="w-full border border-border bg-bg px-2 py-1.5 text-sm"
    >
      <option value="">{loading ? t('forms.loadingOptions') : t('forms.selectOption')}</option>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
