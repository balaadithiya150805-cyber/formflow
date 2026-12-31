import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { StyledRjsfForm } from '../components/RjsfTheme';
import { ErrorState, LoadingState } from '../components/StateView';
import { ApiClientError, apiFetch, type ApiErrorDetail } from '../lib/api';
import { applyLabelsToSchema, resolveLabelsForLanguage } from '../lib/labels';
import { rjsfValidator } from '../lib/rjsf-validator';

interface LoadedForm {
  code: string;
  name: string;
  version: number;
  formSchema: Record<string, unknown>;
  uiSchema: Record<string, unknown>;
  labels: Record<string, Record<string, string>>;
}

export function DynamicFormPage() {
  const { code = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';

  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<ApiErrorDetail[] | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['forms', code, lang],
    queryFn: () => apiFetch<LoadedForm>(`/api/v1/forms/${code}?lang=${encodeURIComponent(lang)}`),
    enabled: Boolean(code),
  });

  const labeledSchema = useMemo(() => {
    if (!query.data) return null;
    const resolved = resolveLabelsForLanguage(query.data.labels, lang);
    return applyLabelsToSchema(query.data.formSchema, resolved);
  }, [query.data, lang]);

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
      <div className="max-w-xl rounded-xl border border-[#0B7A54]/40 bg-[#E1F7EE] p-6">
        <h1 className="text-lg font-semibold text-[#0A5C40]">{t('forms.submitSuccessTitle')}</h1>
        <p className="mt-2 text-sm text-[#151A33]">
          {t('forms.referenceLabel')}:{' '}
          <span className="font-mono font-semibold text-[#0A5C40]">{submittedRef}</span>
        </p>
        <div className="mt-5 flex flex-wrap gap-3 text-sm">
          <Link
            to="/submissions"
            className="inline-flex h-9 items-center rounded-lg bg-[#5B3FD6] px-4 text-xs font-semibold text-white hover:bg-[#3B23A8]"
          >
            {t('forms.viewSubmissions')}
          </Link>
          <Link
            to="/forms"
            className="inline-flex h-9 items-center rounded-lg border border-[#D5DBEC] bg-white px-4 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
          >
            {t('forms.backToCatalogue')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#D5DBEC] pb-3">
        <h1 className="text-[22px] font-semibold tracking-tight text-[#151A33]">
          {query.data.name}
        </h1>
        <span className="rounded bg-[#ECE9FF] px-2 py-0.5 font-mono text-xs font-semibold text-[#3B23A8]">
          {query.data.code} · v{query.data.version}
        </span>
      </div>

      {submitErrors ? (
        <div
          className="rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] p-3 text-xs font-medium text-[#8F1D1D]"
          role="alert"
        >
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

      <div className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)] md:p-8">
        <StyledRjsfForm
          schema={labeledSchema}
          uiSchema={query.data.uiSchema}
          formContext={{ formCode: code }}
          validator={rjsfValidator}
          onSubmit={({ formData }) => void handleSubmit(formData)}
        >
          <button
            type="submit"
            disabled={submitBusy}
            className="mt-4 h-10 rounded-lg bg-[#5B3FD6] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] disabled:opacity-60"
          >
            {submitBusy ? t('forms.submitting') : t('forms.submitApplication')}
          </button>
        </StyledRjsfForm>
      </div>
    </div>
  );
}
