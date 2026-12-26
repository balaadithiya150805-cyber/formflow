import { useMemo, useState } from 'react';
import { json as jsonLang } from '@codemirror/lang-json';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  FIELD_KEY_REGEX,
  FORM_CODE_REGEX,
  SAFE_RELATION_ALLOWLIST,
  SUPPORTED_LANGUAGES,
  extractRequiredLabelKeys,
  validateLabelCoverage,
  xMaskSchema,
  type SupportedLanguage,
  type WorkflowDefinition,
  type XMaskHint,
} from '@formflow/form-package-spec';
import {
  BUILDER_FIELD_KINDS,
  compileBuilderModelToPackage,
  parsePackageToBuilderModel,
  type BuilderField,
  type BuilderFieldKind,
  type BuilderWarning,
  type FormBuilderModel,
} from '@formflow/form-schema-builder';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { PermissionDeniedState } from '../components/StateView';
import { ApiClientError, apiFetch, type ApiErrorDetail } from '../lib/api';

const WORKFLOW_PRESETS: Record<string, WorkflowDefinition | undefined> = {
  two_level: {
    levels: [
      { level: 1, name: 'Clerk Verification', designationCode: 'CLERK', departmentScope: 'submission_department' },
      { level: 2, name: 'Officer Approval', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' },
    ],
  },
  one_level: {
    levels: [{ level: 1, name: 'Clerk Verification', designationCode: 'CLERK', departmentScope: 'submission_department' }],
  },
  none: undefined,
};

const RELATION_OPTIONS = Object.entries(SAFE_RELATION_ALLOWLIST).flatMap(([table, cols]) =>
  cols.map((column) => ({ table, column, key: `${table}.${column}` })),
);

interface DraftSummary {
  id: string;
  code: string;
  name: string;
}

interface DraftRecord extends DraftSummary {
  builder_model_json: FormBuilderModel;
  workflow_json: WorkflowDefinition | null;
}

function SortableFieldRow({
  field,
  selected,
  index,
  total,
  onSelect,
  onMove,
  onRemove,
  labels,
}: {
  field: BuilderField;
  selected: boolean;
  index: number;
  total: number;
  onSelect: () => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  labels: { drag: string; up: string; down: string; remove: string };
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: field.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between border p-2 text-sm ${
        selected ? 'border-primary bg-surface' : 'border-border bg-bg'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          aria-label={`${labels.drag}: ${field.key}`}
          {...attributes}
          {...listeners}
          className="cursor-grab p-1 text-text-muted hover:text-text"
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
          <div className="truncate font-medium text-text">
            {field.label} {field.required ? '*' : ''}
          </div>
          <div className="truncate font-mono text-xs text-text-muted">
            {field.key} ({field.kind})
          </div>
        </button>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={index === 0}
          aria-label={`${labels.up}: ${field.key}`}
          onClick={() => onMove(-1)}
          className="border border-border p-1 text-xs disabled:opacity-40"
        >
          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          aria-label={`${labels.down}: ${field.key}`}
          onClick={() => onMove(1)}
          className="border border-border p-1 text-xs disabled:opacity-40"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={`${labels.remove}: ${field.key}`}
          onClick={onRemove}
          className="border border-border p-1 text-xs text-error"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function FormStudioPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [draftId, setDraftId] = useState<string | null>(null);
  const [preset, setPreset] = useState<string>('two_level');
  const [model, setModel] = useState<FormBuilderModel>({
    code: 'studio01',
    name: 'Studio Application',
    version: 1,
    fields: [
      { id: 'f_1', key: 'applicant_name', kind: 'text', label: 'Applicant Name', required: true, maxLength: 120 },
    ],
  });
  const [selectedId, setSelectedId] = useState<string | null>('f_1');
  const [rawWarnings, setRawWarnings] = useState<BuilderWarning[]>([]);
  const [rawParseError, setRawParseError] = useState<string | null>(null);

  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [previewPlan, setPreviewPlan] = useState<{
    diff: { classification: string };
    ddl: string[];
  } | null>(null);
  const [previewErrors, setPreviewErrors] = useState<ApiErrorDetail[] | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishedCode, setPublishedCode] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const draftsQuery = useQuery({
    queryKey: ['studio', 'drafts'],
    queryFn: () => apiFetch<{ items: DraftSummary[] }>('/api/v1/studio/drafts'),
    enabled: user?.role === 'tenant_admin',
  });

  const compiledPackage = useMemo(
    () => compileBuilderModelToPackage(model, WORKFLOW_PRESETS[preset]),
    [model, preset],
  );
  const rawJson = useMemo(() => JSON.stringify(compiledPackage, null, 2), [compiledPackage]);
  const enabledLanguages: SupportedLanguage[] = useMemo(
    () => (model.languages?.length ? model.languages : ['en']),
    [model.languages],
  );
  const requiredLabelKeys = useMemo(
    () => extractRequiredLabelKeys(compiledPackage.formSchema, compiledPackage.uiSchema),
    [compiledPackage.formSchema, compiledPackage.uiSchema],
  );
  const coverageErrors = useMemo(
    () =>
      validateLabelCoverage({
        languages: enabledLanguages,
        requiredKeys: requiredLabelKeys,
        labels: compiledPackage.labels,
        allowAutoEnglish: false,
      }),
    [enabledLanguages, requiredLabelKeys, compiledPackage.labels],
  );

  if (user?.role !== 'tenant_admin') {
    return <PermissionDeniedState />;
  }

  function toggleLanguage(lang: SupportedLanguage, checked: boolean) {
    if (lang === 'en') return;
    const current = new Set<SupportedLanguage>(enabledLanguages);
    if (checked) {
      current.add(lang);
    } else {
      current.delete(lang);
    }
    updateModel({ ...model, languages: Array.from(current) });
  }

  function updateTranslationCell(lang: SupportedLanguage, key: string, value: string) {
    const nextLabels = {
      ...(model.labels ?? {}),
      [lang]: {
        ...(model.labels?.[lang] ?? {}),
        [key]: value,
      },
    };
    if (lang === 'en') {
      if (key === 'form.title') {
        updateModel({ ...model, name: value, labels: nextLabels });
        return;
      }
      const fieldMatch = /^field\.([a-z0-9_]+)\.label$/.exec(key);
      if (fieldMatch) {
        const fKey = fieldMatch[1];
        updateModel({
          ...model,
          fields: model.fields.map((f) => (f.key === fKey ? { ...f, label: value } : f)),
          labels: nextLabels,
        });
        return;
      }
    }
    updateModel({ ...model, labels: nextLabels });
  }

  const selectedField = model.fields.find((f) => f.id === selectedId) ?? null;

  function invalidatePreview() {
    setPreviewPlan(null);
    setPreviewErrors(null);
    setPublishedCode(null);
    setSaveMessage(null);
  }

  function updateModel(next: FormBuilderModel) {
    setModel(next);
    invalidatePreview();
  }

  function addField(kind: BuilderFieldKind) {
    const idx = model.fields.length + 1;
    const key = `${kind.replace('-', '_')}_${idx}`;
    const id = `f_${Date.now()}_${idx}`;
    const nextField: BuilderField = {
      id,
      key,
      kind,
      label: `${t(`studio.kinds.${kind}`)} ${idx}`,
      required: false,
      ...(kind === 'select' ? { enumValues: ['option_1', 'option_2'] } : {}),
      ...(kind === 'relation' ? { relation: { table: 'departments', column: 'id' } } : {}),
      ...(kind === 'group'
        ? {
            children: [
              { id: `${id}_c1`, key: 'item_name', kind: 'text', label: 'Item Name', required: true },
            ],
          }
        : {}),
    };
    updateModel({ ...model, fields: [...model.fields, nextField] });
    setSelectedId(id);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = model.fields.findIndex((f) => f.id === active.id);
    const newIdx = model.fields.findIndex((f) => f.id === over.id);
    if (oldIdx !== -1 && newIdx !== -1) {
      updateModel({ ...model, fields: arrayMove(model.fields, oldIdx, newIdx) });
    }
  }

  function moveField(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= model.fields.length) return;
    updateModel({ ...model, fields: arrayMove(model.fields, idx, target) });
  }

  function removeField(id: string) {
    const next = model.fields.filter((f) => f.id !== id);
    updateModel({ ...model, fields: next });
    if (selectedId === id) setSelectedId(next[0]?.id ?? null);
  }

  function updateSelected(patch: Partial<BuilderField>) {
    if (!selectedField) return;
    updateModel({
      ...model,
      fields: model.fields.map((f) => (f.id === selectedField.id ? { ...f, ...patch } : f)),
    });
  }

  function handleRawJsonChange(text: string) {
    setRawParseError(null);
    try {
      const parsedJson = JSON.parse(text) as unknown;
      const res = parsePackageToBuilderModel(parsedJson);
      if (!res.ok) {
        setRawParseError(res.error);
        return;
      }
      setRawWarnings(res.warnings);
      updateModel(res.model);
    } catch (err) {
      setRawParseError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  }

  async function loadDraft(id: string) {
    if (!id) {
      setDraftId(null);
      return;
    }
    const d = await apiFetch<DraftRecord>(`/api/v1/studio/drafts/${id}`);
    setDraftId(d.id);
    setModel(d.builder_model_json);
    setSelectedId(d.builder_model_json.fields[0]?.id ?? null);
    invalidatePreview();
  }

  async function saveDraft() {
    setSaveBusy(true);
    setSaveMessage(null);
    try {
      const body = {
        code: model.code,
        name: model.name,
        builderModel: model,
        workflow: WORKFLOW_PRESETS[preset] ?? null,
        labels: compiledPackage.labels ?? {},
      };
      if (draftId) {
        await apiFetch(`/api/v1/studio/drafts/${draftId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        const created = await apiFetch<{ id: string }>('/api/v1/studio/drafts', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        setDraftId(created.id);
      }
      setSaveMessage(t('studio.draftSaved'));
      await queryClient.invalidateQueries({ queryKey: ['studio', 'drafts'] });
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : t('app.errorFallback'));
    } finally {
      setSaveBusy(false);
    }
  }

  async function runPreview() {
    setPreviewBusy(true);
    setPreviewErrors(null);
    setPreviewPlan(null);
    try {
      const res = await apiFetch<{
        valid: boolean;
        plan: { diff: { classification: string }; ddl: string[] };
      }>('/api/v1/hub/preview', {
        method: 'POST',
        body: JSON.stringify(compiledPackage),
      });
      setPreviewPlan(res.plan);
    } catch (err) {
      if (err instanceof ApiClientError && err.details?.length) {
        setPreviewErrors(err.details);
      } else {
        setPreviewErrors([{ message: err instanceof Error ? err.message : t('app.errorFallback') }]);
      }
    } finally {
      setPreviewBusy(false);
    }
  }

  async function confirmPublish() {
    setPublishBusy(true);
    try {
      const res = await apiFetch<{ formCode: string }>('/api/v1/hub/publish', {
        method: 'POST',
        body: JSON.stringify(compiledPackage),
      });
      setPublishedCode(res.formCode);
      setConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['forms'] });
      await queryClient.invalidateQueries({ queryKey: ['hub', 'forms'] });
    } finally {
      setPublishBusy(false);
    }
  }

  const codeValid = FORM_CODE_REGEX.test(model.code);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3">
        <div>
          <h1 className="text-lg font-semibold text-primary">{t('studio.heading')}</h1>
          <p className="text-xs text-text-muted">{t('studio.subheading')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('studio.draftSelect')}
            value={draftId ?? ''}
            onChange={(e) => void loadDraft(e.target.value)}
            className="border border-border bg-bg px-2 py-1.5 text-xs"
          >
            <option value="">{t('studio.newDraft')}</option>
            {(draftsQuery.data?.items ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>

          <select
            aria-label={t('studio.workflowPreset')}
            value={preset}
            onChange={(e) => {
              setPreset(e.target.value);
              invalidatePreview();
            }}
            className="border border-border bg-bg px-2 py-1.5 text-xs"
          >
            <option value="two_level">{t('studio.presetTwoLevel')}</option>
            <option value="one_level">{t('studio.presetOneLevel')}</option>
            <option value="none">{t('studio.presetNone')}</option>
          </select>

          <button
            type="button"
            disabled={saveBusy || !codeValid}
            onClick={() => void saveDraft()}
            className="border border-border bg-surface px-3 py-1.5 text-xs font-medium"
          >
            {saveBusy ? t('studio.savingDraft') : t('studio.saveDraft')}
          </button>

          <button
            type="button"
            disabled={previewBusy}
            onClick={() => void runPreview()}
            className="border border-primary bg-bg px-3 py-1.5 text-xs font-medium text-primary"
          >
            {t('hub.previewBtn')}
          </button>

          <button
            type="button"
            disabled={!previewPlan || previewBusy}
            onClick={() => setConfirmOpen(true)}
            className="bg-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            {t('hub.publishBtn')}
          </button>
        </div>
      </div>

      {saveMessage ? <p className="text-xs font-medium text-success">{saveMessage}</p> : null}
      {publishedCode ? (
        <div className="flex items-center justify-between border border-success bg-surface p-3 text-xs text-success">
          <span>{t('hub.publishedSuccess')}</span>
          <Link to={`/forms/${publishedCode}`} className="font-medium underline">
            {t('hub.openLiveForm')}
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {/* Left: Form Metadata + Field Palette */}
        <aside className="space-y-4 border border-border bg-bg p-3 md:col-span-3">
          <div className="space-y-2">
            <div>
              <label htmlFor="studio-code" className="block text-xs font-medium">
                {t('studio.formCode')}
              </label>
              <input
                id="studio-code"
                value={model.code}
                onChange={(e) => updateModel({ ...model, code: e.target.value })}
                className="mt-1 w-full border border-border px-2 py-1 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="studio-name" className="block text-xs font-medium">
                {t('studio.formName')}
              </label>
              <input
                id="studio-name"
                value={model.name}
                onChange={(e) => updateModel({ ...model, name: e.target.value })}
                className="mt-1 w-full border border-border px-2 py-1 text-xs"
              />
            </div>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase text-text-muted">
              {t('studio.paletteHeading')}
            </h2>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {BUILDER_FIELD_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => addField(kind)}
                  className="inline-flex items-center gap-1 border border-border bg-surface px-2 py-1.5 text-left text-xs hover:bg-border/30"
                >
                  <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{t(`studio.kinds.${kind}`)}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center: Canvas + Raw JSON */}
        <section className="border border-border bg-bg p-3 md:col-span-5">
          <Tabs.Root defaultValue="canvas">
            <Tabs.List className="mb-3 flex border-b border-border text-xs font-medium">
              <Tabs.Trigger
                value="canvas"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.canvasTab')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="raw"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.rawTab')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="translations"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.tabTranslations')}
              </Tabs.Trigger>
            </Tabs.List>

            <Tabs.Content value="canvas" className="space-y-2">
              {model.fields.length === 0 ? (
                <p className="bg-surface p-4 text-xs text-text-muted">{t('studio.canvasEmpty')}</p>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={model.fields.map((f) => f.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="space-y-2">
                      {model.fields.map((field, idx) => (
                        <SortableFieldRow
                          key={field.id}
                          field={field}
                          selected={field.id === selectedId}
                          index={idx}
                          total={model.fields.length}
                          onSelect={() => setSelectedId(field.id)}
                          onMove={(delta) => moveField(idx, delta)}
                          onRemove={() => removeField(field.id)}
                          labels={{
                            drag: t('studio.dragHandle'),
                            up: t('studio.moveUp'),
                            down: t('studio.moveDown'),
                            remove: t('studio.removeField'),
                          }}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </Tabs.Content>

            <Tabs.Content value="raw">
              <CodeMirror
                value={rawJson}
                height="320px"
                extensions={[
                  jsonLang(),
                  EditorView.contentAttributes.of({ 'aria-label': t('studio.rawEditorLabel') }),
                ]}
                onCreateEditor={(view) => {
                  view.scrollDOM.setAttribute('tabindex', '0');
                }}
                onChange={handleRawJsonChange}
              />
              {rawParseError ? <p className="mt-2 text-xs text-error">{rawParseError}</p> : null}
              {rawWarnings.length > 0 ? (
                <ul className="mt-2 space-y-1 text-xs text-warning">
                  {rawWarnings.map((w, i) => (
                    <li key={i}>
                      {w.path}: {w.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Tabs.Content>

            <Tabs.Content value="translations" className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-border bg-surface p-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-medium">{t('studio.languagesLabel')}:</span>
                  {SUPPORTED_LANGUAGES.map((lang) => {
                    const checked = enabledLanguages.includes(lang);
                    return (
                      <label key={lang} className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={lang === 'en'}
                          onChange={(e) => toggleLanguage(lang, e.target.checked)}
                        />
                        <span className="uppercase">{lang}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t('studio.coverageLabel')}:</span>
                  {enabledLanguages.map((lang) => {
                    const bundle = (compiledPackage.labels as Record<string, Record<string, string> | undefined>)[lang] ?? {};
                    const count = requiredLabelKeys.filter((k) => (bundle[k] ?? '').trim().length > 0).length;
                    const complete = count === requiredLabelKeys.length;
                    return (
                      <span
                        key={lang}
                        className={`border px-1.5 py-0.5 font-mono ${
                          complete ? 'border-success text-success' : 'border-error text-error'
                        }`}
                      >
                        {lang.toUpperCase()}: {count}/{requiredLabelKeys.length}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-border text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface">
                      <th className="p-2">{t('studio.colKey')}</th>
                      {enabledLanguages.map((lang) => (
                        <th key={lang} className="p-2">
                          {lang === 'en'
                            ? t('studio.langEn')
                            : lang === 'ta'
                              ? t('studio.langTa')
                              : t('studio.langHi')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {requiredLabelKeys.map((key) => (
                      <tr key={key} className="border-b border-border">
                        <td className="p-2 font-mono text-[11px]">{key}</td>
                        {enabledLanguages.map((lang) => {
                          const bundle =
                            (compiledPackage.labels as Record<string, Record<string, string> | undefined>)[lang] ?? {};
                          const val = bundle[key] ?? '';
                          const missing = val.trim().length === 0;
                          return (
                            <td key={lang} className="p-1.5">
                              <input
                                type="text"
                                aria-label={`${key} (${lang})`}
                                value={val}
                                onChange={(e) => updateTranslationCell(lang, key, e.target.value)}
                                className={`w-full border px-2 py-1 ${
                                  missing ? 'border-error bg-error/5' : 'border-border bg-bg'
                                }`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {coverageErrors.length > 0 ? (
                <p className="text-error">
                  {coverageErrors.length} {t('hub.validationErrors')}
                </p>
              ) : null}
            </Tabs.Content>
          </Tabs.Root>
        </section>

        {/* Right: Field Property Inspector */}
        <aside className="border border-border bg-bg p-3 md:col-span-4">
          <h2 className="text-xs font-semibold uppercase text-text-muted">
            {t('studio.inspectorHeading')}
          </h2>
          {!selectedField ? (
            <p className="mt-2 text-xs text-text-muted">{t('studio.inspectorEmpty')}</p>
          ) : (
            <div className="mt-3 space-y-3 text-xs">
              <div>
                <label htmlFor="insp-key" className="block font-medium">
                  {t('studio.fieldKey')}
                </label>
                <input
                  id="insp-key"
                  value={selectedField.key}
                  onChange={(e) => updateSelected({ key: e.target.value })}
                  className="mt-1 w-full border border-border px-2 py-1 font-mono"
                />
                {!FIELD_KEY_REGEX.test(selectedField.key) ? (
                  <p className="mt-1 text-error">{t('studio.invalidKey')}</p>
                ) : null}
              </div>

              <div>
                <label htmlFor="insp-label" className="block font-medium">
                  {t('studio.fieldLabel')}
                </label>
                <input
                  id="insp-label"
                  value={selectedField.label}
                  onChange={(e) => updateSelected({ label: e.target.value })}
                  className="mt-1 w-full border border-border px-2 py-1"
                />
              </div>

              <div>
                <label htmlFor="insp-help" className="block font-medium">
                  {t('studio.fieldHelp')}
                </label>
                <input
                  id="insp-help"
                  value={selectedField.help ?? ''}
                  onChange={(e) => updateSelected({ help: e.target.value || undefined })}
                  className="mt-1 w-full border border-border px-2 py-1"
                />
              </div>

              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={selectedField.required}
                  onChange={(e) => updateSelected({ required: e.target.checked })}
                />
                <span>{t('studio.fieldRequired')}</span>
              </label>

              {selectedField.kind === 'text' || selectedField.kind === 'textarea' ? (
                <div>
                  <label htmlFor="insp-maxlen" className="block font-medium">
                    {t('studio.fieldMaxLength')}
                  </label>
                  <input
                    id="insp-maxlen"
                    type="number"
                    value={selectedField.maxLength ?? ''}
                    onChange={(e) =>
                      updateSelected({
                        maxLength: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    className="mt-1 w-full border border-border px-2 py-1"
                  />
                </div>
              ) : null}

              {selectedField.kind === 'select' ? (
                <div>
                  <label htmlFor="insp-opts" className="block font-medium">
                    {t('studio.fieldOptions')}
                  </label>
                  <input
                    id="insp-opts"
                    value={(selectedField.enumValues ?? []).join(', ')}
                    onChange={(e) =>
                      updateSelected({
                        enumValues: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="mt-1 w-full border border-border px-2 py-1"
                  />
                </div>
              ) : null}

              {selectedField.kind !== 'boolean' &&
              selectedField.kind !== 'relation' &&
              selectedField.kind !== 'group' ? (
                <div>
                  <label htmlFor="insp-mask" className="block font-medium">
                    {t('studio.fieldMask')}
                  </label>
                  <select
                    id="insp-mask"
                    value={selectedField.mask ?? ''}
                    onChange={(e) =>
                      updateSelected({
                        mask: (e.target.value || undefined) as XMaskHint | undefined,
                      })
                    }
                    className="mt-1 w-full border border-border bg-bg px-2 py-1"
                  >
                    <option value="">{t('studio.maskNone')}</option>
                    {xMaskSchema.options.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {selectedField.kind === 'relation' ? (
                <div>
                  <label htmlFor="insp-rel" className="block font-medium">
                    {t('studio.fieldRelation')}
                  </label>
                  <select
                    id="insp-rel"
                    value={
                      selectedField.relation
                        ? `${selectedField.relation.table}.${selectedField.relation.column}`
                        : 'departments.id'
                    }
                    onChange={(e) => {
                      const [table = 'departments', column = 'id'] = e.target.value.split('.');
                      updateSelected({ relation: { table, column } });
                    }}
                    className="mt-1 w-full border border-border bg-bg px-2 py-1"
                  >
                    {RELATION_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.key}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          )}
        </aside>
      </div>

      {previewErrors ? (
        <div className="border border-error p-3 text-xs text-error" role="alert">
          {previewErrors.map((e, i) => (
            <div key={i}>
              {e.path ? <span className="font-mono">{e.path}: </span> : null}
              {e.message}
            </div>
          ))}
        </div>
      ) : null}

      {previewPlan ? (
        <div className="border border-border bg-surface p-3 text-xs">
          <div className="font-semibold">
            {t('hub.tabDiff')}: {previewPlan.diff.classification}
          </div>
          <pre className="mt-2 overflow-x-auto bg-bg p-2 font-mono">{previewPlan.ddl.join('\n')}</pre>
        </div>
      ) : null}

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
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="border border-border bg-surface px-3 py-1.5 text-xs font-medium"
              >
                {t('hub.cancel')}
              </button>
              <button
                type="button"
                disabled={publishBusy}
                onClick={() => void confirmPublish()}
                className="bg-primary px-3 py-1.5 text-xs font-medium text-white"
              >
                {publishBusy ? t('hub.publishing') : t('hub.confirmPublish')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
