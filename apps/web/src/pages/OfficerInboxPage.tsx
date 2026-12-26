import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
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
    <div className="space-y-4">
      <h1 className="text-lg font-semibold text-primary">{t('inbox.heading')}</h1>

      {inboxQuery.isLoading ? <LoadingState /> : null}
      {inboxQuery.error ? (
        <ErrorState message={inboxQuery.error.message} onRetry={() => void inboxQuery.refetch()} />
      ) : null}
      {inboxQuery.data && inboxQuery.data.items.length === 0 ? (
        <EmptyState message={t('inbox.empty')} />
      ) : null}
      {inboxQuery.data && inboxQuery.data.items.length > 0 ? (
        <table className="w-full border-collapse border border-border text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-surface text-xs">
              <th className="p-2">{t('submissions.colReference')}</th>
              <th className="p-2">{t('hub.colFormName')}</th>
              <th className="p-2">{t('submissions.colLevel')}</th>
              <th className="p-2">{t('submissions.colRevision')}</th>
              <th className="p-2">{t('hub.colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {inboxQuery.data.items.map((item) => (
              <tr key={item.id} className="border-b border-border">
                <td className="p-2 font-mono">{item.referenceNo}</td>
                <td className="p-2">{item.formName}</td>
                <td className="p-2">L{item.currentLevel}</td>
                <td className="p-2">r{item.revisionNo}</td>
                <td className="p-2">
                  <button
                    type="button"
                    onClick={() => void openReview(item.id)}
                    className="bg-primary px-3 py-1 text-xs font-medium text-white"
                  >
                    {t('inbox.reviewBtn')}
                  </button>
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
              {t('inbox.reviewTitle')} — {selected?.referenceNo}
            </Dialog.Title>

            <pre className="mt-3 overflow-x-auto bg-surface p-3 font-mono text-xs">
              {selected ? JSON.stringify(selected.payload, null, 2) : ''}
            </pre>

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

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('REJECT')}
                className="border border-error bg-bg px-3 py-1.5 text-xs font-medium text-error"
              >
                {t('inbox.rejectBtn')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('RETURN')}
                className="border border-warning bg-bg px-3 py-1.5 text-xs font-medium text-warning"
              >
                {t('inbox.returnBtn')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('APPROVE')}
                className="bg-primary px-3 py-1.5 text-xs font-medium text-white"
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
