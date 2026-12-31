import { AlertCircle, CheckCircle2, FileArchive, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { StyledRjsfForm } from '../components/RjsfTheme';
import { ApiClientError, apiFetch } from '../lib/api';
import {
  buildPreviewUiSchema,
  parsePackageZip,
  parseStandaloneSchemaJson,
  toPublishableFormPackage,
  type GeneratedPackageFiles,
  type ValidationIssue,
} from '../lib/json-package-builder';
import { rjsfValidator } from '../lib/rjsf-validator';

interface PublishResponse {
  formDefinitionId: string;
  formVersionId: string;
  formCode: string;
  version: number;
}

export function UploadPackagePage() {
  const { t } = useTranslation();

  const [fileName, setFileName] = useState<string | null>(null);
  const [bundle, setBundle] = useState<GeneratedPackageFiles | null>(null);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [previewData, setPreviewData] = useState<Record<string, unknown>>({});

  const [submitting, setSubmitting] = useState<'publish' | 'draft' | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    kind: 'published' | 'draft';
    name: string;
    code: string;
  } | null>(null);

  const reset = () => {
    setFileName(null);
    setBundle(null);
    setIssues([]);
    setPreviewData({});
    setApiError(null);
    setSuccessInfo(null);
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setApiError(null);
    setSuccessInfo(null);
    setPreviewData({});

    if (file.name.toLowerCase().endsWith('.zip')) {
      const buffer = new Uint8Array(await file.arrayBuffer());
      const res = parsePackageZip(buffer);
      if (res.ok) {
        setBundle(res.bundle);
        setIssues([]);
      } else {
        setBundle(null);
        setIssues(res.issues);
      }
      return;
    }

    if (file.name.toLowerCase().endsWith('.json')) {
      const text = await file.text();
      const res = parseStandaloneSchemaJson(text, file.name);
      if (res.ok) {
        setBundle(res.bundle);
        setIssues([]);
      } else {
        setBundle(null);
        setIssues(res.issues);
      }
      return;
    }

    setBundle(null);
    setIssues([
      {
        file: file.name,
        message: 'Unsupported file type. Please upload a .zip package or a .json schema file.',
      },
    ]);
  };

  const handlePublish = async () => {
    if (!bundle) return;
    setSubmitting('publish');
    setApiError(null);
    setSuccessInfo(null);

    try {
      const payload = toPublishableFormPackage(bundle);
      const res = await apiFetch<PublishResponse>('/api/v1/hub/publish', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSuccessInfo({
        kind: 'published',
        name: bundle.manifest.name,
        code: res.formCode,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setApiError(err.message);
      } else {
        setApiError(t('app.errorFallback'));
      }
    } finally {
      setSubmitting(null);
    }
  };

  const handleSaveDraft = async () => {
    if (!bundle) return;
    setSubmitting('draft');
    setApiError(null);
    setSuccessInfo(null);

    try {
      await apiFetch('/api/v1/studio/drafts', {
        method: 'POST',
        body: JSON.stringify({
          code: bundle.manifest.code,
          name: bundle.manifest.name,
          builderModel: {
            formSchema: bundle.formSchema,
            uiSchema: buildPreviewUiSchema(bundle),
          },
          workflow: {
            levels: bundle.workflow.levels.map((lvl, idx) => ({
              level: idx + 1,
              name: lvl.name,
              designationCode: lvl.designationCode,
              departmentScope: lvl.departmentScope ?? 'submission_department',
            })),
          },
          labels: {
            en: bundle.labelsEn,
          },
        }),
      });
      setSuccessInfo({
        kind: 'draft',
        name: bundle.manifest.name,
        code: bundle.manifest.code,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setApiError(err.message);
      } else {
        setApiError(t('app.errorFallback'));
      }
    } finally {
      setSubmitting(null);
    }
  };

  const fieldCount = bundle
    ? Object.keys((bundle.formSchema.properties ?? {}) as Record<string, unknown>).length
    : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#151A33]">
          {t('uploadPackage.heading')}
        </h1>
        <p className="mt-1 text-sm text-[#4A5473]">{t('uploadPackage.subheading')}</p>
      </div>

      {/* Upload Card */}
      <section className="rounded-xl border border-dashed border-[#5B3FD6]/50 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9FF] text-[#5B3FD6]">
          <FileArchive className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-[#151A33]">
          {t('uploadPackage.dropTitle')}
        </h2>
        <p className="mx-auto mt-1 max-w-xl text-xs text-[#626C8C]">
          {t('uploadPackage.dropHint')}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <label
            htmlFor="package-file-input"
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#5B3FD6] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] focus-within:ring-2 focus-within:ring-[#5B3FD6]/30"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>{t('uploadPackage.chooseFile')}</span>
            <input
              id="package-file-input"
              type="file"
              accept=".zip,.json,application/zip,application/json"
              onChange={(e) => void handleFileSelected(e)}
              className="sr-only"
            />
          </label>
          {fileName ? (
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-10 items-center rounded-lg border border-[#D5DBEC] bg-white px-4 text-sm font-semibold text-[#4A5473] hover:bg-[#F5F5FC]"
            >
              {t('uploadPackage.resetBtn')}
            </button>
          ) : null}
        </div>
        {fileName ? (
          <p className="mt-3 font-mono text-xs text-[#4A5473]">{fileName}</p>
        ) : null}
      </section>

      {/* Validation issues */}
      {issues.length > 0 ? (
        <div
          role="alert"
          className="rounded-xl border border-[#C2272E]/40 bg-[#FDECEC] p-5 text-sm text-[#8F1D1D]"
        >
          <div className="mb-2 flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('uploadPackage.validationHeading')}</span>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {issues.map((issue, idx) => (
              <li key={idx}>
                <strong>{issue.file}:</strong> {issue.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* API Error */}
      {apiError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#C2272E]/40 bg-[#FDECEC] p-4 text-sm text-[#8F1D1D]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{apiError}</span>
        </div>
      ) : null}

      {/* Success Banner */}
      {successInfo ? (
        <div className="rounded-xl border border-[#0B7A8C]/40 bg-[#E6F4F7] p-5 text-[#085E6C]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              {successInfo.kind === 'published'
                ? t('uploadPackage.successPublished', {
                    name: successInfo.name,
                    code: successInfo.code,
                  })
                : t('uploadPackage.successDraft', {
                    name: successInfo.name,
                    code: successInfo.code,
                  })}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-3">
            {successInfo.kind === 'published' ? (
              <Link
                to="/forms"
                className="inline-flex h-9 items-center rounded-lg bg-[#0B7A8C] px-4 text-xs font-semibold text-white hover:bg-[#085f6d]"
              >
                {t('uploadPackage.viewForms')}
              </Link>
            ) : null}
            <Link
              to="/studio"
              className="inline-flex h-9 items-center rounded-lg border border-[#0B7A8C] bg-white px-4 text-xs font-semibold text-[#0B7A8C] hover:bg-[#F5F5FC]"
            >
              {t('uploadPackage.openInStudio')}
            </Link>
          </div>
        </div>
      ) : null}

      {/* Summary & Live Preview */}
      {bundle ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold text-[#151A33]">
              {t('uploadPackage.summaryHeading')}
            </h2>
            <dl className="grid gap-4 sm:grid-cols-4">
              <div className="rounded-lg bg-[#F5F5FC] p-3">
                <dt className="text-xs font-medium text-[#626C8C]">
                  {t('jsonBuilder.formName')}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[#151A33]">
                  {bundle.manifest.name}
                </dd>
              </div>
              <div className="rounded-lg bg-[#F5F5FC] p-3">
                <dt className="text-xs font-medium text-[#626C8C]">
                  {t('jsonBuilder.shortCode')}
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-[#3B23A8]">
                  {bundle.manifest.code}
                </dd>
              </div>
              <div className="rounded-lg bg-[#F5F5FC] p-3">
                <dt className="text-xs font-medium text-[#626C8C]">
                  {t('jsonBuilder.versionNumber')}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[#151A33]">
                  v{bundle.manifest.version}
                </dd>
              </div>
              <div className="rounded-lg bg-[#F5F5FC] p-3">
                <dt className="text-xs font-medium text-[#626C8C]">
                  {t('uploadPackage.fieldCount')} / {t('uploadPackage.approvalLevels')}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[#0B7A8C]">
                  {fieldCount} / {bundle.workflow.levels.length}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handlePublish()}
                className="h-10 rounded-lg bg-[#5B3FD6] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] disabled:opacity-50"
              >
                {submitting === 'publish'
                  ? t('uploadPackage.publishing')
                  : t('uploadPackage.publishBtn')}
              </button>
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleSaveDraft()}
                className="h-10 rounded-lg border border-[#D5DBEC] bg-white px-5 text-sm font-semibold text-[#151A33] transition-colors hover:bg-[#F5F5FC] disabled:opacity-50"
              >
                {submitting === 'draft'
                  ? t('uploadPackage.savingDraft')
                  : t('uploadPackage.saveDraftBtn')}
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold text-[#151A33]">
              {t('uploadPackage.livePreviewHeading')}
            </h2>
            <StyledRjsfForm
              schema={bundle.formSchema}
              uiSchema={buildPreviewUiSchema(bundle)}
              formData={previewData}
              validator={rjsfValidator}
              onChange={(e) => setPreviewData((e.formData ?? {}) as Record<string, unknown>)}
              onSubmit={() => {
                // Preview only
              }}
            />
          </section>
        </div>
      ) : null}
    </div>
  );
}
