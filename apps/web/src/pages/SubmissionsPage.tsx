import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import Form from '@rjsf/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingState } from '../components/StateView';
import { apiFetch } from '../lib/api';
import { applyLabelsToSchema, resolveLabelsForLanguage } from '../lib/labels';
import { rjsfValidator } from '../lib/rjsf-validator';

interface ActionRecord {
  id: string;
  level: number;
  action: string;
  remarks: string | null;
  actorName: string;
  createdAt: string;
}

interface SubmissionRow {
  id: string;
  referenceNo: string;
  status: string;
  currentLevel: number | null;
  revisionNo: number;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface SubmissionDetail extends SubmissionRow {
  formCode: string;
  formName: string;
  formSchema: Record<string, unknown>;
  uiSchema: Record<string, unknown>;
  labels?: Record<string, Record<string, string>>;
  maskedFields: string[];
  actions: ActionRecord[];
}

export function SubmissionsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<SubmissionDetail | null>(null);
  const [resubmitData, setResubmitData] = useState<Record<string, unknown>>({});
  const [resubmitError, setResubmitError] = useState<string | null>(null);
  const [resubmitBusy, setResubmitBusy] = useState(false);

  const query = useQuery({
    queryKey: ['submissions'],
    queryFn: () => apiFetch<{ items: SubmissionRow[] }>('/api/v1/submissions'),
  });

  async function openDetail(id: string) {
    setResubmitError(null);
    const detail = await apiFetch<SubmissionDetail>(
      `/api/v1/submissions/${id}?lang=${encodeURIComponent(lang)}`,
    );
    // Strip x-mask fields from initial resubmit formData so masked strings are never resubmitted
    const cleanData: Record<string, unknown> = { ...detail.payload };
    for (const key of detail.maskedFields ?? []) {
      delete cleanData[key];
    }
    setResubmitData(cleanData);
    setSelected(detail);
  }

  async function handleResubmit(formData: unknown) {
    if (!selected) return;
    setResubmitBusy(true);
    setResubmitError(null);
    try {
      await apiFetch(`/api/v1/forms/${selected.formCode}/submissions/${selected.id}/resubmit`, {
        method: 'PUT',
        body: JSON.stringify(formData),
      });
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey: ['submissions'] });
    } catch (err) {
      setResubmitError(err instanceof Error ? err.message : t('app.errorFallback'));
    } finally {
      setResubmitBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold text-primary">{t('submissions.heading')}</h1>

      {query.isLoading ? <LoadingState /> : null}
      {query.error ? (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data && query.data.items.length === 0 ? (
        <EmptyState message={t('submissions.empty')} />
      ) : null}
      {query.data && query.data.items.length > 0 ? (
        <table className="w-full border-collapse border border-border text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-surface text-xs">
              <th className="p-2">{t('submissions.colReference')}</th>
              <th className="p-2">{t('submissions.colStatus')}</th>
              <th className="p-2">{t('submissions.colLevel')}</th>
              <th className="p-2">{t('submissions.colRevision')}</th>
              <th className="p-2">{t('submissions.colCreated')}</th>
            </tr>
          </thead>
          <tbody>
            {query.data.items.map((row) => (
              <tr key={row.id} className="border-b border-border">
                <td className="p-2 font-mono">
                  <button
                    type="button"
                    onClick={() => void openDetail(row.id)}
                    className="text-accent underline"
                  >
                    {row.referenceNo}
                  </button>
                </td>
                <td className="p-2 text-xs font-medium">{row.status}</td>
                <td className="p-2">{row.currentLevel ?? '-'}</td>
                <td className="p-2">r{row.revisionNo}</td>
                <td className="p-2 text-xs text-text-muted">
                  {new Date(row.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <Dialog.Root open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 max-h-[85vh] w-full max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-auto border border-border bg-bg p-6 shadow-md">
            <Dialog.Title className="text-base font-semibold text-primary">
              {t('submissions.detailTitle')} — {selected?.referenceNo} ({selected?.status})
            </Dialog.Title>

            <pre className="mt-3 overflow-x-auto bg-surface p-3 font-mono text-xs">
              {selected ? JSON.stringify(selected.payload, null, 2) : ''}
            </pre>

            <div className="mt-4">
              <h3 className="text-xs font-semibold uppercase text-text-muted">
                {t('submissions.timeline')}
              </h3>
              {selected && selected.actions.length > 0 ? (
                <ul className="mt-1 space-y-1 border border-border bg-surface p-2 text-xs">
                  {selected.actions.map((a) => (
                    <li key={a.id}>
                      L{a.level} <strong>{a.action}</strong> ({a.actorName})
                      {a.remarks ? ` — ${a.remarks}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-text-muted">{t('submissions.noActions')}</p>
              )}
            </div>

            {selected?.status === 'RETURNED' ? (
              <div className="mt-4 border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-warning">
                  {t('submissions.resubmitHeading')}
                </h3>
                {selected.maskedFields.length > 0 ? (
                  <p className="mt-1 text-xs text-text-muted">{t('submissions.maskedNotice')}</p>
                ) : null}
                {resubmitError ? (
                  <p className="mt-2 text-xs text-error" role="alert">
                    {resubmitError}
                  </p>
                ) : null}
                <div className="mt-3">
                  <Form
                    schema={applyLabelsToSchema(
                      selected.formSchema,
                      resolveLabelsForLanguage(selected.labels, lang),
                    )}
                    uiSchema={selected.uiSchema}
                    formData={resubmitData}
                    onChange={({ formData }) => setResubmitData(formData as Record<string, unknown>)}
                    validator={rjsfValidator}
                    onSubmit={({ formData }) => void handleResubmit(formData)}
                  >
                    <button
                      type="submit"
                      disabled={resubmitBusy}
                      className="mt-3 bg-primary px-4 py-2 text-xs font-medium text-white"
                    >
                      {resubmitBusy ? t('submissions.resubmitting') : t('submissions.resubmitBtn')}
                    </button>
                  </Form>
                </div>
              </div>
            ) : null}

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="border border-border bg-surface px-3 py-1.5 text-xs font-medium"
              >
                {t('submissions.close')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
