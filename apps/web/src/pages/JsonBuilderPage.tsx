import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyledRjsfForm } from '../components/RjsfTheme';
import { apiFetch } from '../lib/api';
import {
  buildPackageFiles,
  buildPreviewUiSchema,
  createPackageZip,
  getPackageZipFilename,
  normalizeFormCode,
  slugifyFormCode,
  toFieldKey,
  validatePackageBundle,
  type ApprovalCondition,
  type BuilderApprovalLevel,
  type BuilderField,
  type BuilderFieldType,
  type GeneratedPackageFiles,
  type ValidationIssue,
} from '../lib/json-package-builder';
import { rjsfValidator } from '../lib/rjsf-validator';

interface OrgDirectoryResponse {
  designations: Array<{ id: string; code: string; name: string }>;
  officerCountsByDesignation: Record<string, number>;
}

const FALLBACK_DESIGNATIONS = [
  { id: 'fallback-l1', code: 'L1_OFFICER', name: 'L1 Officer' },
  { id: 'fallback-l2', code: 'L2_OFFICER', name: 'L2 Officer' },
  { id: 'fallback-l3', code: 'L3_OFFICER', name: 'L3 Officer' },
  { id: 'fallback-l4', code: 'L4_OFFICER', name: 'L4 Officer' },
  { id: 'fallback-l5', code: 'L5_OFFICER', name: 'L5 Officer' },
];

const STANDARD_DESIGNATION_CODES = new Set(FALLBACK_DESIGNATIONS.map((d) => d.code));

let uidCounter = 1;
function nextUid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${uidCounter}`;
}

function createEmptyField(): BuilderField {
  return {
    id: nextUid('fld'),
    label: '',
    type: 'text',
    key: '',
    keyTouched: false,
    required: false,
    choices: ['Option 1', 'Option 2'],
    maxLength: '',
    hideAfterSending: false,
    minimum: '',
    maximum: '',
  };
}

function createEmptyLevel(defaultCode: string, index: number): BuilderApprovalLevel {
  return {
    id: nextUid('lvl'),
    name: index === 1 ? 'Only check' : `Approval level ${index}`,
    designationCodes: defaultCode ? [defaultCode] : ['L1_OFFICER'],
    condition: 'always',
    dueDays: '',
  };
}

export function JsonBuilderPage() {
  const { t } = useTranslation();

  const [formName, setFormName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [version, setVersion] = useState(1);

  const [fields, setFields] = useState<BuilderField[]>([createEmptyField()]);
  const [designations, setDesignations] = useState(FALLBACK_DESIGNATIONS);
  const [officerCounts, setOfficerCounts] = useState<Record<string, number>>({});
  const [levels, setLevels] = useState<BuilderApprovalLevel[]>([
    createEmptyLevel('L1_OFFICER', 1),
  ]);

  const [generated, setGenerated] = useState<GeneratedPackageFiles | null>(null);
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<Record<string, unknown>>({});

  useEffect(() => {
    let active = true;
    apiFetch<OrgDirectoryResponse>('/api/v1/studio/org-directory')
      .then((res) => {
        if (!active) return;
        const standard = (res.designations ?? []).filter((d) =>
          STANDARD_DESIGNATION_CODES.has(d.code),
        );
        if (standard.length > 0) {
          setDesignations(standard);
          setOfficerCounts(res.officerCountsByDesignation ?? {});
        }
      })
      .catch(() => {
        // Gracefully keep fallback designations
      });
    return () => {
      active = false;
    };
  }, []);

  const handleFormNameChange = (value: string) => {
    setFormName(value);
    if (!codeTouched) {
      setShortCode(slugifyFormCode(value));
    }
  };

  const handleFieldChange = (id: string, patch: Partial<BuilderField>) => {
    setFields((prev) =>
      prev.map((f, idx) => {
        if (f.id !== id) return f;
        const next: BuilderField = { ...f, ...patch };
        if (patch.label !== undefined && !f.keyTouched) {
          next.key = toFieldKey(patch.label, idx + 1);
        }
        return next;
      }),
    );
  };

  const moveField = (index: number, delta: -1 | 1) => {
    setFields((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      if (!moved) return prev;
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const removeField = (id: string) => {
    setFields((prev) => (prev.length > 1 ? prev.filter((f) => f.id !== id) : prev));
  };

  const handleChoiceChange = (fieldId: string, cIdx: number, val: string) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const nextChoices = [...f.choices];
        nextChoices[cIdx] = val;
        return { ...f, choices: nextChoices };
      }),
    );
  };

  const addChoice = (fieldId: string) => {
    setFields((prev) =>
      prev.map((f) =>
        f.id === fieldId
          ? { ...f, choices: [...f.choices, `Option ${f.choices.length + 1}`] }
          : f,
      ),
    );
  };

  const removeChoice = (fieldId: string, cIdx: number) => {
    setFields((prev) =>
      prev.map((f) =>
        f.id === fieldId && f.choices.length > 1
          ? { ...f, choices: f.choices.filter((_, i) => i !== cIdx) }
          : f,
      ),
    );
  };

  const handleLevelChange = (id: string, patch: Partial<BuilderApprovalLevel>) => {
    setLevels((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const addLevelDesignation = (levelId: string, code: string) => {
    if (!code) return;
    setLevels((prev) =>
      prev.map((l) => {
        if (l.id !== levelId || l.designationCodes.includes(code)) return l;
        return { ...l, designationCodes: [...l.designationCodes, code] };
      }),
    );
  };

  const removeLevelDesignation = (levelId: string, code: string) => {
    setLevels((prev) =>
      prev.map((l) => {
        if (l.id !== levelId) return l;
        return { ...l, designationCodes: l.designationCodes.filter((c) => c !== code) };
      }),
    );
  };

  const moveLevel = (index: number, delta: -1 | 1) => {
    setLevels((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      if (!moved) return prev;
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const removeLevel = (id: string) => {
    setLevels((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  };

  const handleMakeJson = () => {
    const bundle = buildPackageFiles({
      name: formName,
      code: shortCode,
      version,
      fields,
      levels,
    });
    setGenerated(bundle);
    setValidationIssues(validatePackageBundle(bundle));
  };

  const handleCheckAndPreview = () => {
    if (!generated) return;
    const issues = validatePackageBundle(generated);
    setValidationIssues(issues);
    if (issues.length === 0) {
      setPreviewData({});
      setPreviewOpen(true);
    }
  };

  const handleDownloadZip = () => {
    if (!generated) return;
    const zipBytes = createPackageZip(generated);
    const filename = getPackageZipFilename(generated);
    const blob = new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const copyJson = async (key: string, data: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API may be blocked in some headless contexts
    }
  };

  const outputEntries = useMemo(() => {
    if (!generated) return [];
    return [
      { key: 'manifest', path: 'manifest.json', data: generated.manifest },
      { key: 'schema', path: 'form.schema.json', data: generated.formSchema },
      { key: 'workflow', path: 'workflow.json', data: generated.workflow },
      { key: 'labels', path: 'labels/en.json', data: generated.labelsEn },
    ];
  }, [generated]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#151A33]">
          {t('jsonBuilder.heading')}
        </h1>
        <p className="mt-1 text-sm text-[#4A5473]">{t('jsonBuilder.subheading')}</p>
      </div>

      {/* Card 1 — The form */}
      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-[#151A33]">
          {t('jsonBuilder.cardForm')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="jb-form-name"
              className="mb-1.5 block text-sm font-semibold text-[#151A33]"
            >
              {t('jsonBuilder.formName')}
            </label>
            <input
              id="jb-form-name"
              type="text"
              value={formName}
              onChange={(e) => handleFormNameChange(e.target.value)}
              placeholder="e.g. Community Hall Booking"
              className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
            />
          </div>

          <div>
            <label
              htmlFor="jb-short-code"
              className="mb-1.5 block text-sm font-semibold text-[#151A33]"
            >
              {t('jsonBuilder.shortCode')}
            </label>
            <input
              id="jb-short-code"
              type="text"
              value={shortCode}
              onChange={(e) => {
                setCodeTouched(true);
                setShortCode(normalizeFormCode(e.target.value));
              }}
              placeholder="hallbook"
              className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 font-mono text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
            />
            <p className="mt-1 text-xs text-[#626C8C]">{t('jsonBuilder.shortCodeHint')}</p>
          </div>

          <div>
            <label
              htmlFor="jb-version"
              className="mb-1.5 block text-sm font-semibold text-[#151A33]"
            >
              {t('jsonBuilder.versionNumber')}
            </label>
            <input
              id="jb-version"
              type="number"
              min={1}
              step={1}
              value={version}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                setVersion(Number.isNaN(parsed) || parsed < 1 ? 1 : parsed);
              }}
              className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
            />
          </div>
        </div>
      </section>

      {/* Card 2 — Fields */}
      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-[#151A33]">
          {t('jsonBuilder.cardFields')}
        </h2>

        <div className="space-y-4">
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="rounded-lg border border-[#D5DBEC] bg-[#FCFCFF] p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#3B23A8]">
                  {t('jsonBuilder.fieldHeading', { index: idx + 1 })}
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => moveField(idx, -1)}
                    disabled={idx === 0}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D5DBEC] bg-white px-2 py-1 text-xs font-medium text-[#4A5473] hover:bg-[#F5F5FC] disabled:opacity-40"
                    aria-label={`${t('jsonBuilder.moveUp')} ${t('jsonBuilder.fieldHeading', { index: idx + 1 })}`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.moveUp')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => moveField(idx, 1)}
                    disabled={idx === fields.length - 1}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D5DBEC] bg-white px-2 py-1 text-xs font-medium text-[#4A5473] hover:bg-[#F5F5FC] disabled:opacity-40"
                    aria-label={`${t('jsonBuilder.moveDown')} ${t('jsonBuilder.fieldHeading', { index: idx + 1 })}`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.moveDown')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeField(field.id)}
                    disabled={fields.length <= 1}
                    className="inline-flex items-center gap-1 rounded-md border border-[#C2272E]/40 bg-[#FDECEC] px-2 py-1 text-xs font-medium text-[#8F1D1D] hover:bg-[#FDECEC]/80 disabled:opacity-40"
                    aria-label={`${t('jsonBuilder.remove')} ${t('jsonBuilder.fieldHeading', { index: idx + 1 })}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.remove')}</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${field.id}-label`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.fieldName')}
                  </label>
                  <input
                    id={`${field.id}-label`}
                    type="text"
                    value={field.label}
                    onChange={(e) => handleFieldChange(field.id, { label: e.target.value })}
                    placeholder="e.g. Applicant Name"
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${field.id}-type`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.fieldType')}
                  </label>
                  <select
                    id={`${field.id}-type`}
                    value={field.type}
                    onChange={(e) =>
                      handleFieldChange(field.id, {
                        type: e.target.value as BuilderFieldType,
                      })
                    }
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  >
                    <option value="text">{t('jsonBuilder.types.text')}</option>
                    <option value="textarea">{t('jsonBuilder.types.textarea')}</option>
                    <option value="number">{t('jsonBuilder.types.number')}</option>
                    <option value="date">{t('jsonBuilder.types.date')}</option>
                    <option value="dropdown">{t('jsonBuilder.types.dropdown')}</option>
                    <option value="checkbox">{t('jsonBuilder.types.checkbox')}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`${field.id}-key`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.shortKey')}
                  </label>
                  <input
                    id={`${field.id}-key`}
                    type="text"
                    value={field.key}
                    onChange={(e) =>
                      handleFieldChange(field.id, {
                        key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                        keyTouched: true,
                      })
                    }
                    placeholder="applicant_name"
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 font-mono text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label
                    htmlFor={`${field.id}-req`}
                    className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#151A33]"
                  >
                    <input
                      id={`${field.id}-req`}
                      type="checkbox"
                      checked={field.required}
                      onChange={(e) =>
                        handleFieldChange(field.id, { required: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-[#D5DBEC] accent-[#5B3FD6]"
                    />
                    <span>{t('jsonBuilder.mustBeAnswered')}</span>
                  </label>
                </div>
              </div>

              {/* Type-specific options */}
              {field.type === 'dropdown' ? (
                <div className="mt-4 space-y-2 border-t border-[#D5DBEC] pt-3">
                  {field.choices.map((choice, cIdx) => (
                    <div key={`${field.id}-c-${cIdx}`} className="flex items-center gap-2">
                      <label
                        htmlFor={`${field.id}-choice-${cIdx}`}
                        className="w-24 shrink-0 text-xs font-semibold text-[#4A5473]"
                      >
                        {t('jsonBuilder.choiceLabel', { index: cIdx + 1 })}
                      </label>
                      <input
                        id={`${field.id}-choice-${cIdx}`}
                        type="text"
                        value={choice}
                        onChange={(e) => handleChoiceChange(field.id, cIdx, e.target.value)}
                        className="flex-1 rounded-lg border border-[#D5DBEC] bg-white px-3 py-1.5 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                      />
                      <button
                        type="button"
                        onClick={() => removeChoice(field.id, cIdx)}
                        disabled={field.choices.length <= 1}
                        className="rounded-md border border-[#D5DBEC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#8F1D1D] hover:bg-[#FDECEC] disabled:opacity-40"
                      >
                        {t('jsonBuilder.remove')}
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => addChoice(field.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0B7A8C]/40 bg-[#E6F4F7] px-3 py-1.5 text-xs font-semibold text-[#085E6C] hover:bg-[#d7edf2]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.addChoice')}</span>
                  </button>
                </div>
              ) : null}

              {field.type === 'text' || field.type === 'textarea' ? (
                <div className="mt-4 grid gap-3 border-t border-[#D5DBEC] pt-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`${field.id}-maxlen`}
                      className="mb-1 block text-xs font-semibold text-[#4A5473]"
                    >
                      {t('jsonBuilder.longestLength')}
                    </label>
                    <input
                      id={`${field.id}-maxlen`}
                      type="number"
                      min={1}
                      value={field.maxLength ?? ''}
                      onChange={(e) =>
                        handleFieldChange(field.id, {
                          maxLength: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      placeholder="Optional (e.g. 200)"
                      className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-1.5 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${field.id}-mask`}
                      className="mb-1 block text-xs font-semibold text-[#4A5473]"
                    >
                      {t('jsonBuilder.hideAfterSending')}
                    </label>
                    <select
                      id={`${field.id}-mask`}
                      value={field.hideAfterSending ? 'yes' : 'no'}
                      onChange={(e) =>
                        handleFieldChange(field.id, {
                          hideAfterSending: e.target.value === 'yes',
                        })
                      }
                      className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-1.5 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                    >
                      <option value="no">{t('app.no')}</option>
                      <option value="yes">{t('app.yes')}</option>
                    </select>
                  </div>
                </div>
              ) : null}

              {field.type === 'number' ? (
                <div className="mt-4 grid gap-3 border-t border-[#D5DBEC] pt-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`${field.id}-min`}
                      className="mb-1 block text-xs font-semibold text-[#4A5473]"
                    >
                      {t('jsonBuilder.minimum')}
                    </label>
                    <input
                      id={`${field.id}-min`}
                      type="number"
                      value={field.minimum ?? ''}
                      onChange={(e) =>
                        handleFieldChange(field.id, {
                          minimum: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-1.5 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${field.id}-max`}
                      className="mb-1 block text-xs font-semibold text-[#4A5473]"
                    >
                      {t('jsonBuilder.maximum')}
                    </label>
                    <input
                      id={`${field.id}-max`}
                      type="number"
                      value={field.maximum ?? ''}
                      onChange={(e) =>
                        handleFieldChange(field.id, {
                          maximum: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-1.5 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setFields((prev) => [...prev, createEmptyField()])}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-white px-4 py-2 text-sm font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{t('jsonBuilder.addField')}</span>
        </button>
      </section>

      {/* Card 3 — Approval levels */}
      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-[#151A33]">
          {t('jsonBuilder.cardLevels')}
        </h2>

        <div className="space-y-4">
          {levels.map((level, idx) => (
            <div
              key={level.id}
              className="rounded-lg border border-[#D5DBEC] bg-[#FCFCFF] p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0B7A8C]">
                  {t('jsonBuilder.levelHeading', { index: idx + 1 })}
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => moveLevel(idx, -1)}
                    disabled={idx === 0}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D5DBEC] bg-white px-2 py-1 text-xs font-medium text-[#4A5473] hover:bg-[#F5F5FC] disabled:opacity-40"
                    aria-label={`${t('jsonBuilder.moveUp')} ${t('jsonBuilder.levelHeading', { index: idx + 1 })}`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.moveUp')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => moveLevel(idx, 1)}
                    disabled={idx === levels.length - 1}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D5DBEC] bg-white px-2 py-1 text-xs font-medium text-[#4A5473] hover:bg-[#F5F5FC] disabled:opacity-40"
                    aria-label={`${t('jsonBuilder.moveDown')} ${t('jsonBuilder.levelHeading', { index: idx + 1 })}`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.moveDown')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeLevel(level.id)}
                    disabled={levels.length <= 1}
                    className="inline-flex items-center gap-1 rounded-md border border-[#C2272E]/40 bg-[#FDECEC] px-2 py-1 text-xs font-medium text-[#8F1D1D] hover:bg-[#FDECEC]/80 disabled:opacity-40"
                    aria-label={`${t('jsonBuilder.remove')} ${t('jsonBuilder.levelHeading', { index: idx + 1 })}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('jsonBuilder.remove')}</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor={`${level.id}-name`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.levelName')}
                  </label>
                  <input
                    id={`${level.id}-name`}
                    type="text"
                    value={level.name}
                    onChange={(e) => handleLevelChange(level.id, { name: e.target.value })}
                    placeholder="e.g. L1 Verification"
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor={`${level.id}-approvers`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.whoApproves')}
                  </label>
                  <select
                    id={`${level.id}-approvers`}
                    value=""
                    onChange={(e) => addLevelDesignation(level.id, e.target.value)}
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  >
                    <option value="">{t('jsonBuilder.selectApprover')}</option>
                    {designations.map((desig) => {
                      const selected = level.designationCodes.includes(desig.code);
                      const count = officerCounts[desig.code];
                      return (
                        <option key={desig.code} value={desig.code} disabled={selected}>
                          {desig.name} ({desig.code})
                          {typeof count === 'number' ? ` · ${count}` : ''}
                        </option>
                      );
                    })}
                  </select>
                  {level.designationCodes.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {level.designationCodes.map((code) => {
                        const desig = designations.find((d) => d.code === code);
                        const label = desig ? `${desig.name} (${desig.code})` : code;
                        return (
                          <span
                            key={code}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#5B3FD6]/30 bg-[#ECE9FF] px-3 py-1 text-xs font-semibold text-[#3B23A8]"
                          >
                            <span>{label}</span>
                            <button
                              type="button"
                              onClick={() => removeLevelDesignation(level.id, code)}
                              aria-label={t('jsonBuilder.removeApprover', { name: label })}
                              className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[#3B23A8] transition-colors hover:bg-[#5B3FD6]/15 focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/30"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`${level.id}-cond`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.askThisLevel')}
                  </label>
                  <select
                    id={`${level.id}-cond`}
                    value={level.condition}
                    onChange={(e) =>
                      handleLevelChange(level.id, {
                        condition: e.target.value as ApprovalCondition,
                      })
                    }
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  >
                    <option value="always">{t('jsonBuilder.condAlways')}</option>
                    <option value="high_value">{t('jsonBuilder.condHighValue')}</option>
                    <option value="manual_review">{t('jsonBuilder.condManualReview')}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`${level.id}-days`}
                    className="mb-1 block text-xs font-semibold text-[#151A33]"
                  >
                    {t('jsonBuilder.daysToDecide')}
                  </label>
                  <input
                    id={`${level.id}-days`}
                    type="number"
                    min={1}
                    value={level.dueDays ?? ''}
                    onChange={(e) =>
                      handleLevelChange(level.id, {
                        dueDays: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    placeholder="e.g. 5"
                    className="w-full rounded-lg border border-[#D5DBEC] bg-white px-3 py-2 text-sm text-[#151A33] focus:border-[#5B3FD6] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            setLevels((prev) => [
              ...prev,
              createEmptyLevel(designations[0]?.code ?? 'L1_OFFICER', prev.length + 1),
            ])
          }
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-white px-4 py-2 text-sm font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{t('jsonBuilder.addLevel')}</span>
        </button>
      </section>

      {/* Primary action */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleMakeJson}
          className="h-11 rounded-lg bg-[#5B3FD6] px-6 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#3B23A8] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/30"
        >
          {t('jsonBuilder.makeJson')}
        </button>
      </div>

      {/* Output Card — Your JSON */}
      {generated ? (
        <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold text-[#151A33]">
            {t('jsonBuilder.outputHeading')}
          </h2>

          {validationIssues.length > 0 ? (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] p-3 text-sm text-[#8F1D1D]"
            >
              <ul className="list-disc space-y-1 pl-5">
                {validationIssues.map((issue, idx) => (
                  <li key={idx}>
                    <strong>{issue.file}:</strong> {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#0B7A8C]/30 bg-[#E6F4F7] px-3 py-2 text-sm font-medium text-[#085E6C]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('jsonBuilder.previewValid')}</span>
            </div>
          )}

          <div className="space-y-2.5">
            {outputEntries.map((entry, idx) => (
              <details
                key={entry.key}
                open={idx === 1}
                className="group rounded-lg border border-[#D5DBEC] bg-[#FCFCFF]"
              >
                <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 font-mono text-sm font-semibold text-[#151A33] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/25">
                  <ChevronRight
                    className="h-4 w-4 text-[#5B3FD6] transition-transform group-open:rotate-90"
                    aria-hidden="true"
                  />
                  <span>{entry.path}</span>
                </summary>
                <div className="flex justify-end border-t border-[#D5DBEC] bg-white px-4 py-2">
                  <button
                    type="button"
                    onClick={() => void copyJson(entry.key, entry.data)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D5DBEC] bg-white px-2.5 py-1 text-xs font-medium text-[#4A5473] hover:bg-[#F5F5FC]"
                  >
                    {copiedKey === entry.key ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#085E6C]" aria-hidden="true" />
                        <span>{t('jsonBuilder.copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('jsonBuilder.copy')}</span>
                      </>
                    )}
                  </button>
                </div>
                <pre
                  tabIndex={0}
                  className="max-h-72 overflow-auto border-t border-[#D5DBEC] bg-[#F5F5FC] p-4 font-mono text-xs text-[#151A33] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#5B3FD6]/25"
                >
                  {JSON.stringify(entry.data, null, 2)}
                </pre>
              </details>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCheckAndPreview}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#5B3FD6] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/30"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>{t('jsonBuilder.checkAndPreview')}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#5B3FD6] bg-white px-5 text-sm font-semibold text-[#5B3FD6] transition-colors hover:bg-[#ECE9FF] focus:outline-none focus:ring-2 focus:ring-[#5B3FD6]/30"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t('jsonBuilder.downloadZip')}</span>
            </button>
          </div>
        </section>
      ) : null}

      {/* Interactive preview dialog */}
      <Dialog.Root open={previewOpen} onOpenChange={setPreviewOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-[#151A33]/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(92vw,720px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-xl focus:outline-none">
            <div className="flex items-start justify-between gap-4 border-b border-[#D5DBEC] pb-3">
              <div>
                <Dialog.Title className="text-lg font-semibold text-[#151A33]">
                  {t('jsonBuilder.previewModalTitle')}
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-[#626C8C]">
                  {t('jsonBuilder.previewModalSubtitle')}
                </Dialog.Description>
              </div>
              <Dialog.Close
                className="rounded-lg border border-[#D5DBEC] p-1.5 text-[#4A5473] hover:bg-[#F5F5FC]"
                aria-label={t('submissions.close')}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Dialog.Close>
            </div>

            {generated ? (
              <div className="mt-4 space-y-5">
                <StyledRjsfForm
                  schema={generated.formSchema}
                  uiSchema={buildPreviewUiSchema(generated)}
                  formData={previewData}
                  validator={rjsfValidator}
                  onChange={(e) => setPreviewData((e.formData ?? {}) as Record<string, unknown>)}
                  onSubmit={() => {
                    // Preview only — do not persist
                  }}
                />

                <div className="rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] p-4">
                  <h3 className="mb-2 text-sm font-semibold text-[#151A33]">
                    {t('jsonBuilder.approvalSummaryTitle')}
                  </h3>
                  <ol className="space-y-1.5 text-xs text-[#4A5473]">
                    {generated.workflow.levels.map((lvl) => (
                      <li key={lvl.level} className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#ECE9FF] px-2 py-0.5 font-semibold text-[#3B23A8]">
                          L{lvl.level}
                        </span>
                        <span className="font-semibold text-[#151A33]">{lvl.name}</span>
                        <span>→ {lvl.designationCode}</span>
                        {lvl.dueDays ? <span>({lvl.dueDays}d SLA)</span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
