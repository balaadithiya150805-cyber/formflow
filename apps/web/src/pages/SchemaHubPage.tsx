import { useState, type ChangeEvent } from 'react';
import { json as jsonLang } from '@codemirror/lang-json';
import { yaml as yamlLang } from '@codemirror/lang-yaml';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PermissionDeniedState,
} from '../components/StateView';
import { ApiClientError, apiFetch, type ApiErrorDetail } from '../lib/api';

const SAMPLE_PACKAGE = JSON.stringify(
  {
    manifest: {
      specVersion: '0.1.0',
      code: 'permit01',
      name: 'Equipment Permit Application',
      version: 1,
    },
    formSchema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      additionalProperties: false,
      required: ['applicant_name', 'pan_number', 'requested_amount'],
      properties: {
        applicant_name: { type: 'string', maxLength: 120 },
        pan_number: { type: 'string', maxLength: 20, 'x-mask': 'last4' },
        requested_amount: { type: 'number', minimum: 1 },
      },
    },
    workflow: {
      levels: [
        { level: 1, name: 'L1 Verification', designationCode: 'L1_OFFICER' },
        { level: 2, name: 'L2 Approval', designationCode: 'L2_OFFICER' },
      ],
    },
  },
  null,
  2,
);

interface PreviewPlan {
  ir: { formCode: string; name: string; version: number; generation: number; physicalTable: string };
  diff: {
    classification: 'initial' | 'safe' | 'breaking';
    changes: Array<{ kind: string; path: string; safe: boolean; detail: string }>;
  };
  ddl: string[];
  routes: Array<{ method: string; path: string; operationId: string }>;
  openApi: Record<string, unknown>;
}

interface FormDefRow {
  id: string;
  code: string;
  name: string;
  latest_version: number;
  latest_generation: number;
  status: string;
}

export function SchemaHubPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [source, setSource] = useState(SAMPLE_PACKAGE);
  const [isYaml, setIsYaml] = useState(false);
  const [previewPlan, setPreviewPlan] = useState<PreviewPlan | null>(null);
  const [previewErrors, setPreviewErrors] = useState<ApiErrorDetail[] | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishResult, setPublishResult] = useState<{ formCode: string; version: number } | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [openApiModal, setOpenApiModal] = useState<{ code: string; spec: unknown } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ code: string; name: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedBanner, setDeletedBanner] = useState<string | null>(null);

  async function confirmDeleteForm() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/v1/hub/forms/${deleteTarget.code}`, { method: 'DELETE' });
      const code = deleteTarget.code;
      setDeleteTarget(null);
      setDeletedBanner(t('hub.deletedSuccess', { code }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['hub', 'forms'] }),
        queryClient.invalidateQueries({ queryKey: ['forms'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'drafts'] }),
        queryClient.invalidateQueries({ queryKey: ['submissions'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks', 'inbox'] }),
      ]);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t('app.errorFallback'));
    } finally {
      setDeleteBusy(false);
    }
  }

  const formsQuery = useQuery({
    queryKey: ['hub', 'forms'],
    queryFn: () => apiFetch<{ items: FormDefRow[] }>('/api/v1/hub/forms'),
    enabled: user?.role === 'tenant_admin',
  });

  if (user?.role !== 'tenant_admin') {
    return <PermissionDeniedState />;
  }

  function handleSourceChange(val: string) {
    setSource(val);
    setPreviewPlan(null);
    setPreviewErrors(null);
    setPublishResult(null);
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsYaml(file.name.endsWith('.yaml') || file.name.endsWith('.yml'));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleSourceChange(reader.result);
      }
    };
    reader.readAsText(file);
  }

  async function runPreview() {
    setPreviewBusy(true);
    setPreviewErrors(null);
    setPreviewPlan(null);
    setPublishError(null);
    try {
      const trimmed = source.trimStart();
      const useYaml = isYaml || !trimmed.startsWith('{');
      const res = await apiFetch<{ valid: boolean; plan: PreviewPlan }>('/api/v1/hub/preview', {
        method: 'POST',
        headers: { 'Content-Type': useYaml ? 'text/yaml' : 'application/json' },
        body: source,
      });
      setPreviewPlan(res.plan);
    } catch (err) {
      if (err instanceof ApiClientError && err.details?.length) {
        setPreviewErrors(err.details);
      } else {
        setPreviewErrors([
          { message: err instanceof Error ? err.message : t('app.errorFallback') },
        ]);
      }
    } finally {
      setPreviewBusy(false);
    }
  }

  async function confirmPublish() {
    setPublishBusy(true);
    setPublishError(null);
    try {
      const trimmed = source.trimStart();
      const useYaml = isYaml || !trimmed.startsWith('{');
      const res = await apiFetch<{ formCode: string; version: number }>('/api/v1/hub/publish', {
        method: 'POST',
        headers: { 'Content-Type': useYaml ? 'text/yaml' : 'application/json' },
        body: source,
      });
      setPublishResult(res);
      setConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['hub', 'forms'] });
      await queryClient.invalidateQueries({ queryKey: ['forms'] });
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : t('app.errorFallback'));
    } finally {
      setPublishBusy(false);
    }
  }

  async function openOpenApi(code: string) {
    const spec = await apiFetch<unknown>(`/api/v1/forms/${code}/openapi.json`);
    setOpenApiModal({ code, spec });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-primary">{t('hub.heading')}</h1>
        <p className="text-sm text-text-muted">{t('hub.subheading')}</p>
      </div>

      <section className="border border-border bg-bg p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsYaml(false);
                handleSourceChange(SAMPLE_PACKAGE);
              }}
              className="border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text hover:bg-border/30"
            >
              {t('hub.loadSample')}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text hover:bg-border/30">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('hub.uploadFile')}</span>
              <input
                type="file"
                accept=".json,.yaml,.yml"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runPreview()}
              disabled={previewBusy}
              className="border border-primary bg-bg px-3 py-1.5 text-xs font-medium text-primary hover:bg-surface disabled:opacity-60"
            >
              {t('hub.previewBtn')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!previewPlan || previewBusy}
              className="bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50"
            >
              {t('hub.publishBtn')}
            </button>
          </div>
        </div>

        <div className="border border-border">
          <CodeMirror
            value={source}
            height="300px"
            extensions={[
              isYaml ? yamlLang() : jsonLang(),
              EditorView.contentAttributes.of({ 'aria-label': t('hub.editorLabel') }),
            ]}
            onCreateEditor={(view) => {
              view.scrollDOM.setAttribute('tabindex', '0');
            }}
            onChange={handleSourceChange}
          />
        </div>

        {!previewPlan && !previewErrors ? (
          <p className="mt-2 text-xs text-text-muted">{t('hub.previewRequired')}</p>
        ) : null}

        {previewErrors ? (
          <div className="mt-4 border border-error p-3" role="alert">
            <h2 className="text-sm font-semibold text-error">{t('hub.validationErrors')}</h2>
            <table className="mt-2 w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-surface">
                  <th className="p-2">{t('hub.colPath')}</th>
                  <th className="p-2">{t('hub.colCode')}</th>
                  <th className="p-2">{t('hub.colMessage')}</th>
                </tr>
              </thead>
              <tbody>
                {previewErrors.map((err, i) => (
                  <tr key={i} className="border-b border-border">
                    <td className="p-2 font-mono">{err.path ?? '/'}</td>
                    <td className="p-2 font-mono">{err.code ?? '-'}</td>
                    <td className="p-2">{err.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {previewPlan ? (
          <Tabs.Root defaultValue="diff" className="mt-4 border border-border">
            <Tabs.List className="flex border-b border-border bg-surface text-xs font-medium">
              <Tabs.Trigger value="diff" className="px-3 py-2 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary">
                {t('hub.tabDiff')}
              </Tabs.Trigger>
              <Tabs.Trigger value="ddl" className="px-3 py-2 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary">
                {t('hub.tabDdl')}
              </Tabs.Trigger>
              <Tabs.Trigger value="routes" className="px-3 py-2 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary">
                {t('hub.tabRoutes')}
              </Tabs.Trigger>
              <Tabs.Trigger value="openapi" className="px-3 py-2 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary">
                {t('hub.tabOpenApi')}
              </Tabs.Trigger>
            </Tabs.List>

            <Tabs.Content value="diff" className="p-3 text-xs">
              <span
                className={`inline-block px-2 py-0.5 font-medium text-white ${
                  previewPlan.diff.classification === 'breaking'
                    ? 'bg-error'
                    : previewPlan.diff.classification === 'safe'
                      ? 'bg-success'
                      : 'bg-info'
                }`}
              >
                {previewPlan.diff.classification === 'breaking'
                  ? t('hub.diffBreaking')
                  : previewPlan.diff.classification === 'safe'
                    ? t('hub.diffSafe')
                    : t('hub.diffInitial')}
              </span>
              <p className="mt-2 font-mono text-text-muted">{previewPlan.ir.physicalTable}</p>
              {previewPlan.diff.changes.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {previewPlan.diff.changes.map((c, idx) => (
                    <li key={idx}>
                      <span className="font-mono">{c.path}</span>: {c.detail}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Tabs.Content>

            <Tabs.Content value="ddl" className="p-3">
              <pre className="overflow-x-auto bg-surface p-3 font-mono text-xs">{previewPlan.ddl.join('\n\n')}</pre>
            </Tabs.Content>

            <Tabs.Content value="routes" className="p-3 text-xs">
              <ul className="space-y-1 font-mono">
                {previewPlan.routes.map((r) => (
                  <li key={r.operationId}>
                    {r.method} {r.path}
                  </li>
                ))}
              </ul>
            </Tabs.Content>

            <Tabs.Content value="openapi" className="p-3">
              <pre className="overflow-x-auto bg-surface p-3 font-mono text-xs">
                {JSON.stringify(previewPlan.openApi, null, 2)}
              </pre>
            </Tabs.Content>
          </Tabs.Root>
        ) : null}

        {publishResult ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-success bg-surface p-3 text-sm text-success">
            <span>
              {t('hub.publishedSuccess')} ({publishResult.formCode} v{publishResult.version})
            </span>
            <div className="flex items-center gap-3 text-xs">
              <Link to={`/forms/${publishResult.formCode}`} className="font-medium underline">
                {t('hub.openLiveForm')}
              </Link>
              <button
                type="button"
                onClick={() => void openOpenApi(publishResult.formCode)}
                className="font-medium underline"
              >
                {t('hub.viewOpenApi')}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-text">{t('hub.publishedForms')}</h2>
        {formsQuery.isLoading ? <LoadingState /> : null}
        {formsQuery.error ? (
          <ErrorState
            message={formsQuery.error.message}
            onRetry={() => void formsQuery.refetch()}
          />
        ) : null}
        {formsQuery.data && formsQuery.data.items.length === 0 ? (
          <EmptyState message={t('hub.noForms')} />
        ) : null}
        {deletedBanner ? (
          <div
            className="mb-3 rounded-lg border border-[#0B7A54]/40 bg-[#E1F7EE] p-3 text-xs font-medium text-[#0A5C40]"
            role="status"
          >
            {deletedBanner}
          </div>
        ) : null}
        {formsQuery.data && formsQuery.data.items.length > 0 ? (
          <div className="overflow-x-auto" tabIndex={0}>
            <table className="w-full border-collapse border border-border text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs">
                <th className="p-2">{t('hub.colFormCode')}</th>
                <th className="p-2">{t('hub.colFormName')}</th>
                <th className="p-2">{t('hub.colVersion')}</th>
                <th className="p-2">{t('hub.colGeneration')}</th>
                <th className="p-2">{t('hub.colStatus')}</th>
                <th className="p-2">{t('hub.colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {formsQuery.data.items.map((f) => (
                <tr key={f.id} className="border-b border-border">
                  <td className="p-2 font-mono">{f.code}</td>
                  <td className="p-2">{f.name}</td>
                  <td className="p-2">v{f.latest_version}</td>
                  <td className="p-2">g{f.latest_generation}</td>
                  <td className="p-2">{f.status}</td>
                  <td className="p-2 text-xs">
                    <div className="flex items-center gap-3">
                      <Link to={`/forms/${f.code}`} className="text-accent underline">
                        {t('hub.openLiveForm')}
                      </Link>
                      <button
                        type="button"
                        onClick={() => void openOpenApi(f.code)}
                        className="text-accent underline"
                      >
                        {t('hub.viewOpenApi')}
                      </button>
                      <button
                        type="button"
                        aria-label={`${t('hub.deleteBtn')}: ${f.code}`}
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget({ code: f.code, name: f.name });
                        }}
                        className="rounded border border-[#C2272E]/40 bg-[#FDECEC] px-2 py-0.5 font-semibold text-[#8F1D1D] hover:bg-[#FDECEC]/80"
                      >
                        {t('hub.deleteBtn')}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : null}
      </section>

      <Dialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 w-full max-w-md -translate-x-1/2 -translate-y-1/2 border border-border bg-bg p-6 shadow-md">
            <Dialog.Title className="text-base font-semibold text-primary">
              {t('hub.confirmTitle')}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-text-muted">
              {t('hub.confirmBody')}
            </Dialog.Description>
            {previewPlan?.diff.classification === 'breaking' ? (
              <p className="mt-3 border border-warning bg-surface p-2 text-xs font-medium text-warning">
                {t('hub.confirmBreakingWarn')}
              </p>
            ) : null}
            {publishError ? (
              <p className="mt-3 text-xs text-error">{publishError}</p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text"
              >
                {t('hub.cancel')}
              </button>
              <button
                type="button"
                disabled={publishBusy}
                onClick={() => void confirmPublish()}
                className="bg-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"
              >
                {publishBusy ? t('hub.publishing') : t('hub.confirmPublish')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={openApiModal !== null} onOpenChange={(o) => !o && setOpenApiModal(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 max-h-[80vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-auto border border-border bg-bg p-6 shadow-md">
            <Dialog.Title className="text-base font-semibold text-primary">
              OpenAPI ({openApiModal?.code})
            </Dialog.Title>
            <pre className="mt-3 overflow-x-auto bg-surface p-3 font-mono text-xs">
              {openApiModal ? JSON.stringify(openApiModal.spec, null, 2) : ''}
            </pre>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setOpenApiModal(null)}
                className="border border-border bg-surface px-3 py-1.5 text-xs font-medium"
              >
                {t('submissions.close')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteTarget(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-md">
            <Dialog.Title className="text-base font-semibold text-[#8F1D1D]">
              {t('hub.deleteDialogTitle')}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-[#4A5473]">
              {deleteTarget
                ? t('hub.deleteDialogBody', {
                    name: deleteTarget.name,
                    code: deleteTarget.code,
                  })
                : ''}
            </Dialog.Description>
            {deleteError ? (
              <p className="mt-3 text-xs font-medium text-[#C2272E]" role="alert">
                {deleteError}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="h-9 rounded-lg border border-[#D5DBEC] bg-white px-3.5 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
              >
                {t('hub.cancel')}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void confirmDeleteForm()}
                className="h-9 rounded-lg bg-[#C2272E] px-3.5 text-xs font-semibold text-white hover:bg-[#8F1D1D] disabled:opacity-50"
              >
                {deleteBusy ? t('hub.deleting') : t('hub.confirmDeleteBtn')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
