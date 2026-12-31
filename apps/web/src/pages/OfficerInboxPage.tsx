import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ReadablePayloadView } from '../components/ReadablePayloadView';
import { EmptyState, ErrorState, LoadingState, PermissionDeniedState } from '../components/StateView';
import { useAuth } from '../auth/AuthContext';
import { apiFetch } from '../lib/api';

interface InboxItem {
  id: string;
  referenceNo: string;
  formCode: string;
  formName: string;
  status: string;
  currentLevel: number;
  revisionNo: number;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface ActionRecord {
  id: string;
  level: number;
  action: string;
  remarks: string | null;
  actorName: string;
  createdAt: string;
}

interface SubmissionDetail extends InboxItem {
  formSchema?: Record<string, unknown>;
  uiSchema?: Record<string, unknown>;
  labels?: Record<string, Record<string, string>>;
  actions: ActionRecord[];
}

export function OfficerInboxPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState<SubmissionDetail | null>(null);
  const [remarks, setRemarks] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const inboxQuery = useQuery({
    queryKey: ['tasks', 'inbox'],
    queryFn: () => apiFetch<{ items: InboxItem[] }>('/api/v1/tasks/inbox'),
    enabled: user?.role === 'officer' || user?.role === 'tenant_admin',
  });

  if (user?.role !== 'officer' && user?.role !== 'tenant_admin') {
    return <PermissionDeniedState />;
  }

  async function openReview(id: string) {
    setActionError(null);
    setRemarks('');
    const detail = await apiFetch<SubmissionDetail>(
      `/api/v1/submissions/${id}?lang=${encodeURIComponent(lang)}`,
    );
    setSelected(detail);
  }

  async function performAction(action: 'APPROVE' | 'RETURN' | 'REJECT') {
    if (!selected) return;
    if ((action === 'RETURN' || action === 'REJECT') && !remarks.trim()) {
      setActionError(t('inbox.remarksRequired'));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await apiFetch(`/api/v1/submissions/${selected.id}/actions`, {
        method: 'POST',
        body: JSON.stringify({ action, remarks: remarks.trim() || undefined }),
      });
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'inbox'] });
      await queryClient.invalidateQueries({ queryKey: ['submissions'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('app.errorFallback'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="border-b border-[#D5DBEC] pb-3 text-[22px] font-semibold tracking-tight text-[#151A33]">
        {t('inbox.heading')}
      </h1>

      {inboxQuery.isLoading ? <LoadingState /> : null}
      {inboxQuery.error ? (
        <ErrorState message={inboxQuery.error.message} onRetry={() => void inboxQuery.refetch()} />
      ) : null}
      {inboxQuery.data && inboxQuery.data.items.length === 0 ? (
        <EmptyState message={t('inbox.empty')} />
      ) : null}
      {inboxQuery.data && inboxQuery.data.items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-[#D5DBEC] bg-white shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#D5DBEC] bg-[#FCFCFF] text-xs font-semibold text-[#626C8C]">
                <th className="px-4 py-3">{t('submissions.colReference')}</th>
                <th className="px-4 py-3">{t('hub.colFormName')}</th>
                <th className="px-4 py-3">{t('submissions.colLevel')}</th>
                <th className="px-4 py-3">{t('submissions.colRevision')}</th>
                <th className="px-4 py-3">{t('hub.colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {inboxQuery.data.items.map((item, idx) => (
                <tr
                  key={item.id}
                  className={`border-b border-[#D5DBEC] last:border-b-0 hover:bg-[#F5F5FC] ${
                    idx % 2 === 1 ? 'bg-[#FCFCFF]' : 'bg-white'
                  }`}
                >
                  <td className="px-4 py-3 font-mono text-[13px] font-semibold text-[#151A33]">
                    {item.referenceNo}
                  </td>
                  <td className="px-4 py-3 font-medium text-[#151A33]">{item.formName}</td>
                  <td className="px-4 py-3 font-mono text-xs text-[#3B23A8]">
                    L{item.currentLevel}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#4A5473]">r{item.revisionNo}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => void openReview(item.id)}
                      className="rounded-lg bg-[#5B3FD6] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#3B23A8]"
                    >
                      {t('inbox.reviewBtn')}
                    </button>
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
              {t('inbox.reviewTitle')} — {selected?.referenceNo}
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

            {selected && selected.actions.length > 0 ? (
              <div className="mt-4">
                <h3 className="text-xs font-semibold uppercase text-text-muted">
                  {t('submissions.timeline')}
                </h3>
                <ul className="mt-1 space-y-1 border border-border bg-surface p-2 text-xs">
                  {selected.actions.map((a) => (
                    <li key={a.id}>
                      L{a.level} <strong>{a.action}</strong> ({a.actorName})
                      {a.remarks ? ` — ${a.remarks}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4">
              <label htmlFor="officer-remarks" className="block text-xs font-medium text-text">
                {t('inbox.remarksLabel')}
              </label>
              <textarea
                id="officer-remarks"
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="mt-1 w-full border border-border bg-bg p-2 text-sm text-text"
              />
            </div>

            {actionError ? (
              <p className="mt-2 text-xs text-error" role="alert">
                {actionError}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('REJECT')}
                className="h-9 rounded-lg border border-[#C2272E] bg-[#FDECEC] px-3.5 text-xs font-semibold text-[#8F1D1D] hover:bg-[#FDECEC]/80 disabled:opacity-50"
              >
                {t('inbox.rejectBtn')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('RETURN')}
                className="h-9 rounded-lg border border-[#A65708] bg-[#FFF1CC] px-3.5 text-xs font-semibold text-[#7A4708] hover:bg-[#FFF1CC]/80 disabled:opacity-50"
              >
                {t('inbox.returnBtn')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('APPROVE')}
                className="h-9 rounded-lg bg-[#0B7A54] px-4 text-xs font-semibold text-white hover:bg-[#0A5C40] disabled:opacity-50"
              >
                {busy ? t('inbox.acting') : t('inbox.approveBtn')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
