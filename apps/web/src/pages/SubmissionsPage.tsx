import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { StyledRjsfForm } from '../components/RjsfTheme';
import { ReadablePayloadView } from '../components/ReadablePayloadView';
import { EmptyState, ErrorState, LoadingState } from '../components/StateView';
import { StatusBadge } from '../components/StatusBadge';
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

  const items = query.data?.items ?? [];
  const totalCount = items.length;
  const inReviewCount = items.filter((r) => r.status === 'IN_REVIEW' || r.status === 'SUBMITTED').length;
  const returnedCount = items.filter((r) => r.status === 'RETURNED').length;
  const approvedCount = items.filter((r) => r.status === 'APPROVED').length;

  return (
    <div className="space-y-5">
      <h1 className="border-b border-[#D5DBEC] pb-3 text-[22px] font-semibold tracking-tight text-[#151A33]">
        {t('submissions.heading')}
      </h1>

      {query.data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-4 py-3">
            <div className="text-xs font-semibold text-[#626C8C]">{t('submissions.statTotal')}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-[#151A33]">{totalCount}</div>
          </div>
          <div className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-4 py-3">
            <div className="text-xs font-semibold text-[#626C8C]">{t('submissions.statInReview')}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-[#3B23A8]">{inReviewCount}</div>
          </div>
          <div className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-4 py-3">
            <div className="text-xs font-semibold text-[#626C8C]">{t('submissions.statReturned')}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-[#7A4708]">{returnedCount}</div>
          </div>
          <div className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-4 py-3">
            <div className="text-xs font-semibold text-[#626C8C]">{t('submissions.statApproved')}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-[#0A5C40]">{approvedCount}</div>
          </div>
        </div>
      ) : null}

      {query.isLoading ? <LoadingState /> : null}
      {query.error ? (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data && items.length === 0 ? (
        <EmptyState message={t('submissions.empty')} />
      ) : null}
      {query.data && items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-[#D5DBEC] bg-white shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#D5DBEC] bg-[#FCFCFF] text-xs font-semibold text-[#626C8C]">
                <th className="px-4 py-3">{t('submissions.colReference')}</th>
                <th className="px-4 py-3">{t('submissions.colStatus')}</th>
                <th className="px-4 py-3">{t('submissions.colLevel')}</th>
                <th className="px-4 py-3">{t('submissions.colRevision')}</th>
                <th className="px-4 py-3">{t('submissions.colCreated')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row, idx) => (
                <tr
                  key={row.id}
                  className={`border-b border-[#D5DBEC] last:border-b-0 hover:bg-[#F5F5FC] ${
                    idx % 2 === 1 ? 'bg-[#FCFCFF]' : 'bg-white'
                  }`}
                >
                  <td className="px-4 py-3 font-mono text-[13px] font-semibold">
                    <button
                      type="button"
                      onClick={() => void openDetail(row.id)}
                      className="text-[#5B3FD6] underline hover:text-[#3B23A8]"
                    >
                      {row.referenceNo}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#4A5473]">
                    {row.currentLevel ?? '-'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#4A5473]">r{row.revisionNo}</td>
                  <td className="px-4 py-3 text-xs text-[#626C8C]">
                    {new Date(row.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Dialog.Root open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 max-h-[85vh] w-full max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-auto border border-border bg-bg p-6 shadow-md">
            <Dialog.Title className="text-base font-semibold text-primary">
              {t('submissions.detailTitle')} — {selected?.referenceNo} ({selected?.status})
            </Dialog.Title>

            {selected ? (
              <ReadablePayloadView
                payload={selected.payload}
                formSchema={selected.formSchema}
                uiSchema={selected.uiSchema}
                labels={selected.labels}
                lang={lang}
              />
            ) : null}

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
                  <StyledRjsfForm
                    schema={applyLabelsToSchema(
                      selected.formSchema,
                      resolveLabelsForLanguage(selected.labels, lang),
                    )}
                    uiSchema={selected.uiSchema}
                    formContext={{ formCode: selected.formCode }}
                    formData={resubmitData}
                    onChange={({ formData }) => setResubmitData(formData as Record<string, unknown>)}
                    validator={rjsfValidator}
                    onSubmit={({ formData }) => void handleResubmit(formData)}
                  >
                    <button
                      type="submit"
                      disabled={resubmitBusy}
                      className="mt-3 h-10 rounded-lg bg-[#5B3FD6] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3B23A8]"
                    >
                      {resubmitBusy ? t('submissions.resubmitting') : t('submissions.resubmitBtn')}
                    </button>
                  </StyledRjsfForm>
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg border border-[#D5DBEC] bg-white px-4 py-2 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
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
