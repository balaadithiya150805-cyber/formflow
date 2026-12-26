import { useMemo, useState } from 'react';
import Form from '@rjsf/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/StateView';
import { ApiClientError, apiFetch, type ApiErrorDetail } from '../lib/api';
import { rjsfValidator } from '../lib/rjsf-validator';

interface LoadedForm {
  code: string;
  name: string;
  version: number;
  formSchema: Record<string, unknown>;
  uiSchema: Record<string, unknown>;
  labels: { en: Record<string, string> };
}

function applyLabelsToSchema(
  schema: Record<string, unknown>,
  labels: Record<string, string>,
): Record<string, unknown> {
  const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props) return schema;
  const nextProps: Record<string, Record<string, unknown>> = {};
  for (const [key, prop] of Object.entries(props)) {
    const label = labels[`field.${key}.label`];
    const copy: Record<string, unknown> = { ...prop, ...(label ? { title: label } : {}) };
    if (copy.type === 'array' && typeof copy.items === 'object' && copy.items !== null) {
      const items = copy.items as Record<string, unknown>;
      const childProps = items.properties as Record<string, Record<string, unknown>> | undefined;
      if (childProps) {
        const nextChild: Record<string, Record<string, unknown>> = {};
        for (const [ck, cp] of Object.entries(childProps)) {
          const cl = labels[`field.${key}.${ck}.label`];
          nextChild[ck] = { ...cp, ...(cl ? { title: cl } : {}) };
        }
        copy.items = { ...items, properties: nextChild };
      }
    }
    nextProps[key] = copy;
  }
  return { ...schema, properties: nextProps };
}

export function DynamicFormPage() {
  const { code = '' } = useParams();
  const { t } = useTranslation();

  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<ApiErrorDetail[] | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['forms', code],
    queryFn: () => apiFetch<LoadedForm>(`/api/v1/forms/${code}`),
    enabled: Boolean(code),
  });

  const labeledSchema = useMemo(() => {
    if (!query.data) return null;
    return applyLabelsToSchema(query.data.formSchema, query.data.labels.en);
  }, [query.data]);

  async function handleSubmit(formData: unknown) {
    setSubmitBusy(true);
    setSubmitErrors(null);
    try {
      const res = await apiFetch<{ referenceNo: string }>(
        `/api/v1/forms/${code}/submissions`,
        {
          method: 'POST',
          body: JSON.stringify(formData),
        },
      );
      setSubmittedRef(res.referenceNo);
    } catch (err) {
      if (err instanceof ApiClientError && err.details?.length) {
        setSubmitErrors(err.details);
      } else {
        setSubmitErrors([
          { message: err instanceof Error ? err.message : t('app.errorFallback') },
        ]);
      }
    } finally {
      setSubmitBusy(false);
    }
  }

  if (query.isLoading) return <LoadingState />;
  if (query.error) {
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  }
  if (!query.data || !labeledSchema) return null;

  if (submittedRef) {
    return (
      <div className="border border-success bg-surface p-6">
        <h1 className="text-lg font-semibold text-success">{t('forms.submitSuccessTitle')}</h1>
        <p className="mt-2 text-sm text-text">
          {t('forms.referenceLabel')}:{' '}
          <span className="font-mono font-semibold">{submittedRef}</span>
        </p>
        <div className="mt-4 flex gap-3 text-sm">
          <Link to="/submissions" className="bg-primary px-3 py-1.5 text-xs font-medium text-white">
            {t('forms.viewSubmissions')}
          </Link>
          <Link to="/forms" className="border border-border bg-bg px-3 py-1.5 text-xs font-medium">
            {t('forms.backToCatalogue')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-primary">{query.data.name}</h1>
        <p className="font-mono text-xs text-text-muted">
          {query.data.code} (v{query.data.version})
        </p>
      </div>

      {submitErrors ? (
        <div className="border border-error p-3 text-xs text-error" role="alert">
          <ul className="list-disc space-y-1 pl-4">
            {submitErrors.map((e, i) => (
              <li key={i}>
                {e.path ? <span className="font-mono">{e.path}: </span> : null}
                {e.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="border border-border bg-bg p-4">
        <Form
          schema={labeledSchema}
          uiSchema={query.data.uiSchema}
          validator={rjsfValidator}
          onSubmit={({ formData }) => void handleSubmit(formData)}
        >
          <button
            type="submit"
            disabled={submitBusy}
            className="mt-4 bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {submitBusy ? t('forms.submitting') : t('forms.submitApplication')}
          </button>
        </Form>
      </div>
    </div>
  );
}
