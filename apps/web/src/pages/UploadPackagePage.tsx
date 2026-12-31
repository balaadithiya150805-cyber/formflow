import { AlertCircle, CheckCircle2, FileArchive, Upload, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react';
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
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const clearFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const reset = () => {
    setFileName(null);
    setFileSize(null);
    setBundle(null);
    setIssues([]);
    setPreviewData({});
    setApiError(null);
    setSuccessInfo(null);
    clearFileInput();
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setFileSize(file.size);
    setApiError(null);
    setSuccessInfo(null);
    setPreviewData({});

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      const buffer = new Uint8Array(await file.arrayBuffer());
      const res = parsePackageZip(buffer);
      if (res.ok) {
        setBundle(res.bundle);
        setIssues([]);
      } else {
        setBundle(null);
        setIssues(res.issues);
      }
      clearFileInput();
      return;
    }

    if (lower.endsWith('.json')) {
      const text = await file.text();
      const res = parseStandaloneSchemaJson(text, file.name);
      if (res.ok) {
        setBundle(res.bundle);
        setIssues([]);
      } else {
        setBundle(null);
        setIssues(res.issues);
      }
      clearFileInput();
      return;
    }

    setBundle(null);
    setIssues([
      {
        file: file.name,
        message: t('uploadPackage.unsupportedType'),
      },
    ]);
    clearFileInput();
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await handleFile(file);
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleZoneKeyDown = (event: KeyboardEvent<HTMLLabelElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInputRef.current?.click();
    }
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

      {/* Upload Dropzone Card */}
      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
        <div
          data-testid="package-dropzone"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? 'border-[#5B3FD6] bg-[#F3F0FF]'
              : 'border-[#C7D0E6] bg-[#FAFBFD] hover:border-[#5B3FD6]'
          }`}
        >
          <input
            ref={fileInputRef}
            id="package-file-input"
            type="file"
            accept=".zip,.json,application/zip,application/json"
            onChange={(e) => void handleFileSelected(e)}
            className="sr-only"
          />

          <label
            htmlFor="package-file-input"
            tabIndex={0}
            onKeyDown={handleZoneKeyDown}
            className="flex cursor-pointer flex-col items-center rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/30"
          >
            <span
              className={`mb-3 flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                isDragging ? 'bg-[#5B3FD6] text-white' : 'bg-[#ECE9FF] text-[#5B3FD6]'
              }`}
            >
              {fileName && !isDragging ? (
                <FileArchive className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Upload className="h-6 w-6" aria-hidden="true" />
              )}
            </span>

            <span className="text-base font-semibold text-[#151A33]">
              {isDragging ? t('uploadPackage.dropActive') : t('uploadPackage.dropIdle')}
            </span>

            <span className="mt-1 text-sm font-semibold text-[#5B3FD6] underline underline-offset-2">
              {t('uploadPackage.orClickToBrowse')}
            </span>

            <span className="mt-2 max-w-xl text-xs text-[#626C8C]">
              {t('uploadPackage.dropHint')}
            </span>
          </label>
        </div>

        {fileName ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileArchive className="h-4 w-4 shrink-0 text-[#5B3FD6]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate font-mono text-xs font-semibold text-[#151A33]">
                  {fileName}
                </p>
                {fileSize !== null ? (
                  <p className="text-[11px] text-[#626C8C]">{formatFileSize(fileSize)}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-white px-3 text-xs font-semibold text-[#4A5473] transition-colors hover:bg-[#ECE9FF] hover:text-[#3B23A8] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('uploadPackage.resetBtn')}</span>
            </button>
          </div>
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
