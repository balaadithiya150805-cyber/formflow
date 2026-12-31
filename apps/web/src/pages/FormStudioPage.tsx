import { useEffect, useMemo, useState } from 'react';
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
  type WorkflowLevel,
  type XMaskHint,
} from '@formflow/form-package-spec';
import {
  BUILDER_FIELD_KINDS,
  compileBuilderModelToPackage,
  normalizeWorkflowLevels,
  parsePackageToBuilderModel,
  reorderWorkflowLevels,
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
import { StyledRjsfForm } from '../components/RjsfTheme';
import { PermissionDeniedState } from '../components/StateView';
import { ApiClientError, apiFetch, type ApiErrorDetail } from '../lib/api';
import { applyLabelsToSchema, resolveLabelsForLanguage } from '../lib/labels';
import { rjsfValidator } from '../lib/rjsf-validator';

const DEFAULT_WORKFLOW: WorkflowDefinition = {
  levels: [
    { level: 1, name: 'Clerk Verification', designationCode: 'CLERK', departmentScope: 'submission_department' },
    { level: 2, name: 'Officer Approval', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' },
  ],
};

interface OrgDirectory {
  departments: Array<{ id: string; code: string; name: string }>;
  designations: Array<{ id: string; code: string; name: string }>;
  officerCountsByDesignation: Record<string, number>;
}

interface WorkflowVerifyResult {
  ok: boolean;
  levels: Array<{
    level: number;
    designationCode: string;
    departmentScope: string;
    activeCount: number;
  }>;
  errors: ApiErrorDetail[];
}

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
      className={`flex items-center justify-between rounded-lg border p-2.5 text-sm transition-colors ${
        selected
          ? 'border-[#5B3FD6] bg-[#F2F1FF]'
          : 'border-[#D5DBEC] bg-white hover:border-[#4A5473]'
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

function SortableWorkflowLevelCard({
  cardId,
  level,
  index,
  total,
  activeCount,
  designations,
  onMove,
  onRemove,
  onChange,
  t,
}: {
  cardId: string;
  level: WorkflowLevel;
  index: number;
  total: number;
  activeCount: number;
  designations: Array<{ id: string; code: string; name: string }>;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onChange: (patch: Partial<WorkflowLevel>) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: cardId });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const hasCurrentDes = designations.some((d) => d.code === level.designationCode);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="space-y-3 rounded-lg border border-[#D5DBEC] bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`${t('studio.workflowDragHandle')}: ${level.level}`}
            {...attributes}
            {...listeners}
            className="cursor-grab p-1 text-[#626C8C] hover:text-[#151A33]"
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#5B3FD6] font-mono text-xs font-bold text-white">
            {level.level}
          </span>
          <span className="font-semibold text-[#151A33]">
            {t('studio.workflowLevelTitle', { level: level.level })}
          </span>
          <span
            className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
              activeCount > 0
                ? 'border-[#0B7A54]/40 bg-[#E1F7EE] text-[#0A5C40]'
                : 'border-[#C2272E]/40 bg-[#FDECEC] text-[#8F1D1D]'
            }`}
          >
            {activeCount > 0
              ? t('studio.workflowActiveOfficers', { count: activeCount })
              : t('studio.workflowZeroOfficers')}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={index === 0}
            aria-label={`${t('studio.workflowMoveUp')}: ${level.level}`}
            onClick={() => onMove(-1)}
            className="border border-border p-1 disabled:opacity-40"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            aria-label={`${t('studio.workflowMoveDown')}: ${level.level}`}
            onClick={() => onMove(1)}
            className="border border-border p-1 disabled:opacity-40"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={total <= 1}
            aria-label={`${t('studio.workflowRemoveLevel')}: ${level.level}`}
            onClick={onRemove}
            className="border border-border p-1 text-error disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div>
          <label htmlFor={`wf-name-${cardId}`} className="block font-medium">
            {t('studio.workflowLevelName')}
          </label>
          <input
            id={`wf-name-${cardId}`}
            type="text"
            value={level.name}
            onChange={(e) => onChange({ name: e.target.value })}
            className="mt-1 w-full border border-border bg-bg px-2 py-1"
          />
        </div>

        <div>
          <label htmlFor={`wf-des-${cardId}`} className="block font-medium">
            {t('studio.workflowDesignation')}
          </label>
          <select
            id={`wf-des-${cardId}`}
            value={level.designationCode}
            onChange={(e) => onChange({ designationCode: e.target.value })}
            className="mt-1 w-full border border-border bg-bg px-2 py-1"
          >
            {!hasCurrentDes ? (
              <option value={level.designationCode}>{level.designationCode}</option>
            ) : null}
            {designations.map((d) => (
              <option key={d.id} value={d.code}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`wf-scope-${cardId}`} className="block font-medium">
            {t('studio.workflowDepartmentScope')}
          </label>
          <select
            id={`wf-scope-${cardId}`}
            value={level.departmentScope}
            onChange={(e) =>
              onChange({
                departmentScope:
                  e.target.value === 'any_department'
                    ? 'any_department'
                    : 'submission_department',
              })
            }
            className="mt-1 w-full border border-border bg-bg px-2 py-1"
          >
            <option value="submission_department">{t('studio.workflowScopeSubmission')}</option>
            <option value="any_department">{t('studio.workflowScopeAny')}</option>
          </select>
        </div>
      </div>
    </div>
  );
}

interface PreviewIrField {
  key: string;
  column: string;
  type: string;
  required: boolean;
}

interface PreviewPlanState {
  ir?: {
    tableName: string;
    generation: number;
    fields: PreviewIrField[];
    groups: Array<{ key: string; tableName: string; fields: PreviewIrField[] }>;
  };
  diff: {
    classification: string;
    changes?: Array<{ kind: string; path: string; safe: boolean; detail: string }>;
  };
  ddl: string[];
}

export function FormStudioPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [draftId, setDraftId] = useState<string | null>(null);
  const [model, setModel] = useState<FormBuilderModel>({
    code: 'studio01',
    name: 'Studio Application',
    version: 1,
    workflow: DEFAULT_WORKFLOW,
    fields: [
      { id: 'f_1', key: 'applicant_name', kind: 'text', label: 'Applicant Name', required: true, maxLength: 120 },
    ],
  });
  const [workflowCardIds, setWorkflowCardIds] = useState<string[]>(['wfc_1', 'wfc_2']);
  const [workflowVerify, setWorkflowVerify] = useState<WorkflowVerifyResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>('f_1');
  const [rawWarnings, setRawWarnings] = useState<BuilderWarning[]>([]);
  const [rawParseError, setRawParseError] = useState<string | null>(null);

  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [previewLang, setPreviewLang] = useState<SupportedLanguage>('en');
  const [previewPlan, setPreviewPlan] = useState<PreviewPlanState | null>(null);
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

  const orgDirectoryQuery = useQuery({
    queryKey: ['studio', 'org-directory'],
    queryFn: () => apiFetch<OrgDirectory>('/api/v1/studio/org-directory'),
    enabled: user?.role === 'tenant_admin',
  });

  const datasourcesQuery = useQuery({
    queryKey: ['studio', 'datasources'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          code: string;
          name: string;
          kind: 'static_list' | 'csv' | 'rest';
          cache_ttl_seconds: number;
        }>;
      }>('/api/v1/studio/datasources'),
    enabled: user?.role === 'tenant_admin',
  });

  const [dsCode, setDsCode] = useState('ds01');
  const [dsName, setDsName] = useState('Master List');
  const [dsKind, setDsKind] = useState<'static_list' | 'csv' | 'rest'>('csv');
  const [dsUrl, setDsUrl] = useState('https://example.gov/api/options');
  const [dsCsv, setDsCsv] = useState('value,label\nOPT1,Option 1\nOPT2,Option 2');
  const [dsTtl, setDsTtl] = useState(300);
  const [dsMsg, setDsMsg] = useState<string | null>(null);

  async function createDatasource() {
    setDsMsg(null);
    const config =
      dsKind === 'rest'
        ? { url: dsUrl }
        : dsKind === 'csv'
          ? { csv: dsCsv }
          : { items: [{ value: 'OPT1', label: 'Option 1' }] };
    try {
      await apiFetch('/api/v1/studio/datasources', {
        method: 'POST',
        body: JSON.stringify({
          code: dsCode,
          name: dsName,
          kind: dsKind,
          config,
          cacheTtlSeconds: dsTtl,
        }),
      });
      setDsMsg(t('studio.dsCreated'));
      await queryClient.invalidateQueries({ queryKey: ['studio', 'datasources'] });
    } catch (err) {
      setDsMsg(err instanceof Error ? err.message : t('app.errorFallback'));
    }
  }

  async function deleteDatasource(id: string) {
    await apiFetch(`/api/v1/studio/datasources/${id}`, { method: 'DELETE' });
    await queryClient.invalidateQueries({ queryKey: ['studio', 'datasources'] });
  }

  const compiledPackage = useMemo(
    () => compileBuilderModelToPackage(model),
    [model],
  );
  const workflowLevels = useMemo(
    () => model.workflow?.levels ?? DEFAULT_WORKFLOW.levels,
    [model.workflow],
  );
  const workflowStructureKey = useMemo(
    () =>
      workflowLevels
        .map((l) => `${l.level}:${l.designationCode}:${l.departmentScope}`)
        .join('|'),
    [workflowLevels],
  );

  useEffect(() => {
    if (user?.role !== 'tenant_admin' || !workflowStructureKey) return;
    let cancelled = false;
    const levelsToVerify = workflowStructureKey.split('|').map((entry, idx) => {
      const [, designationCode = 'CLERK', scope = 'submission_department'] = entry.split(':');
      return {
        level: idx + 1,
        name: `Level ${idx + 1}`,
        designationCode,
        departmentScope:
          scope === 'any_department' ? ('any_department' as const) : ('submission_department' as const),
      };
    });
    void apiFetch<WorkflowVerifyResult>('/api/v1/studio/workflow/verify', {
      method: 'POST',
      body: JSON.stringify({ workflow: { levels: levelsToVerify } }),
    })
      .then((res) => {
        if (!cancelled) setWorkflowVerify(res);
      })
      .catch(() => {
        if (!cancelled) setWorkflowVerify(null);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.role, workflowStructureKey]);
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
      ...(kind === 'file' ? { file: { accept: ['application/pdf', 'image/png', 'image/jpeg'], maxSizeMb: 5 } } : {}),
      ...(kind === 'datasource' ? { datasource: { datasourceCode: dsCode || 'ds01', valueField: 'value', labelField: 'label' } } : {}),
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
      const nextLevels = res.model.workflow?.levels ?? DEFAULT_WORKFLOW.levels;
      if (nextLevels.length !== workflowCardIds.length) {
        setWorkflowCardIds(nextLevels.map((_, idx) => `wfc_${Date.now()}_${idx}`));
      }
      updateModel({ ...res.model, workflow: { levels: normalizeWorkflowLevels(nextLevels) } });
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
    const loadedWorkflow =
      d.workflow_json && Array.isArray(d.workflow_json.levels) && d.workflow_json.levels.length > 0
        ? { levels: normalizeWorkflowLevels(d.workflow_json.levels) }
        : DEFAULT_WORKFLOW;
    setModel({ ...d.builder_model_json, workflow: loadedWorkflow });
    setWorkflowCardIds(loadedWorkflow.levels.map((_, idx) => `wfc_${Date.now()}_${idx}`));
    setSelectedId(d.builder_model_json.fields[0]?.id ?? null);
    invalidatePreview();
  }

  function updateWorkflowLevels(nextLevels: WorkflowLevel[], nextCardIds?: string[]) {
    if (nextCardIds) setWorkflowCardIds(nextCardIds);
    updateModel({
      ...model,
      workflow: { levels: normalizeWorkflowLevels(nextLevels) },
    });
  }

  function addWorkflowLevel() {
    const defaultDes = orgDirectoryQuery.data?.designations[0]?.code ?? 'CLERK';
    const nextIdx = workflowLevels.length + 1;
    const nextLevel: WorkflowLevel = {
      level: nextIdx,
      name: `Level ${nextIdx}`,
      designationCode: defaultDes,
      departmentScope: 'submission_department',
    };
    updateWorkflowLevels(
      [...workflowLevels, nextLevel],
      [...workflowCardIds, `wfc_${Date.now()}_${nextIdx}`],
    );
  }

  function moveWorkflowLevel(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= workflowLevels.length) return;
    updateWorkflowLevels(
      reorderWorkflowLevels(workflowLevels, idx, target),
      arrayMove(workflowCardIds, idx, target),
    );
  }

  function removeWorkflowLevel(idx: number) {
    if (workflowLevels.length <= 1) return;
    updateWorkflowLevels(
      workflowLevels.filter((_, i) => i !== idx),
      workflowCardIds.filter((_, i) => i !== idx),
    );
  }

  function handleWorkflowDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = workflowCardIds.indexOf(String(active.id));
    const newIdx = workflowCardIds.indexOf(String(over.id));
    if (oldIdx !== -1 && newIdx !== -1) {
      updateWorkflowLevels(
        reorderWorkflowLevels(workflowLevels, oldIdx, newIdx),
        arrayMove(workflowCardIds, oldIdx, newIdx),
      );
    }
  }

  async function saveDraft() {
    setSaveBusy(true);
    setSaveMessage(null);
    try {
      const body = {
        code: model.code,
        name: model.name,
        builderModel: model,
        workflow: compiledPackage.workflow ?? null,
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
        plan: PreviewPlanState;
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

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedBanner, setDeletedBanner] = useState<string | null>(null);

  async function confirmDeleteForm() {
    if (!codeValid) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/v1/hub/forms/${model.code}`, { method: 'DELETE' });
      const deletedCode = model.code;
      setDeleteOpen(false);
      setDraftId(null);
      setPreviewPlan(null);
      setPublishedCode(null);
      setDeletedBanner(t('hub.deletedSuccess', { code: deletedCode }));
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

  const codeValid = FORM_CODE_REGEX.test(model.code);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#D5DBEC] pb-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#151A33]">
            {t('studio.heading')}
          </h1>
          <p className="text-xs text-[#4A5473]">{t('studio.subheading')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('studio.draftSelect')}
            value={draftId ?? ''}
            onChange={(e) => void loadDraft(e.target.value)}
            className="h-9 rounded-lg border border-[#D5DBEC] bg-white px-2.5 text-xs text-[#151A33]"
          >
            <option value="">{t('studio.newDraft')}</option>
            {(draftsQuery.data?.items ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={saveBusy || !codeValid}
            onClick={() => void saveDraft()}
            className="h-9 rounded-lg border border-[#D5DBEC] bg-white px-3.5 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC] disabled:opacity-50"
          >
            {saveBusy ? t('studio.savingDraft') : t('studio.saveDraft')}
          </button>

          <button
            type="button"
            disabled={previewBusy}
            onClick={() => void runPreview()}
            className="h-9 rounded-lg border border-[#D5D3F5] bg-[#ECE9FF] px-3.5 text-xs font-semibold text-[#3B23A8] hover:bg-[#ECE9FF]/80 disabled:opacity-50"
          >
            {t('hub.previewBtn')}
          </button>

          <button
            type="button"
            disabled={!previewPlan || previewBusy}
            onClick={() => setConfirmOpen(true)}
            className="h-9 rounded-lg bg-[#5B3FD6] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3B23A8] disabled:opacity-50"
          >
            {t('hub.publishBtn')}
          </button>

          <button
            type="button"
            disabled={!codeValid}
            onClick={() => {
              setDeleteError(null);
              setDeleteOpen(true);
            }}
            className="h-9 rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] px-3.5 text-xs font-semibold text-[#8F1D1D] hover:bg-[#FDECEC]/80 disabled:opacity-50"
          >
            {t('hub.deleteBtn')}
          </button>
        </div>
      </div>

      {deletedBanner ? (
        <div
          className="rounded-lg border border-[#0B7A54]/40 bg-[#E1F7EE] p-3 text-xs font-medium text-[#0A5C40]"
          role="status"
        >
          {deletedBanner}
        </div>
      ) : null}

      {saveMessage ? <p className="text-xs font-medium text-success">{saveMessage}</p> : null}
      {publishedCode ? (
        <div className="flex items-center justify-between rounded-[var(--radius)] border border-success/40 bg-success/10 p-3 text-xs font-medium text-success">
          <span>{t('hub.publishedSuccess')}</span>
          <Link to={`/forms/${publishedCode}`} className="underline">
            {t('hub.openLiveForm')}
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Form Metadata + Field Palette */}
        <aside className="space-y-4 rounded-[var(--radius)] border border-border bg-bg p-4 lg:col-span-3">
          <div className="space-y-2.5">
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

          <div className="border-t border-border pt-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              {t('studio.paletteHeading')}
            </h2>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {BUILDER_FIELD_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => addField(kind)}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-border bg-surface px-2 py-1.5 text-left text-xs font-medium transition-colors hover:border-primary/50 hover:bg-surface/80"
                >
                  <Plus className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">{t(`studio.kinds.${kind}`)}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center: Canvas + Raw JSON + Tabs */}
        <section className="rounded-[var(--radius)] border border-border bg-bg p-4 lg:col-span-6">
          <Tabs.Root defaultValue="canvas">
            <Tabs.List className="mb-3 flex flex-wrap gap-1 border-b border-border text-xs font-medium">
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
              <Tabs.Trigger
                value="workflow"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.tabWorkflow')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="livePreview"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.tabLivePreview')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="dataModel"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.tabDataModel')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="changes"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.tabChanges')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="datasources"
                className="px-3 py-1.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:text-primary"
              >
                {t('studio.tabDatasources')}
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

            <Tabs.Content value="workflow" className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-text-muted">
                  {t('studio.tabWorkflow')} (1–{workflowLevels.length})
                </span>
                <button
                  type="button"
                  onClick={addWorkflowLevel}
                  className="inline-flex items-center gap-1 border border-primary bg-bg px-2.5 py-1 font-medium text-primary hover:bg-surface"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('studio.workflowAddLevel')}</span>
                </button>
              </div>

              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleWorkflowDragEnd}
              >
                <SortableContext
                  items={workflowCardIds}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-2">
                    {workflowLevels.map((lvl, idx) => {
                      const cardId = workflowCardIds[idx] ?? `wfc_idx_${idx}`;
                      const verifyEntry = workflowVerify?.levels.find(
                        (v) => v.level === lvl.level,
                      );
                      const fallbackCount =
                        orgDirectoryQuery.data?.officerCountsByDesignation[lvl.designationCode] ?? 0;
                      const activeCount = verifyEntry?.activeCount ?? fallbackCount;
                      return (
                        <SortableWorkflowLevelCard
                          key={cardId}
                          cardId={cardId}
                          level={lvl}
                          index={idx}
                          total={workflowLevels.length}
                          activeCount={activeCount}
                          designations={orgDirectoryQuery.data?.designations ?? []}
                          onMove={(delta) => moveWorkflowLevel(idx, delta)}
                          onRemove={() => removeWorkflowLevel(idx)}
                          onChange={(patch) =>
                            updateWorkflowLevels(
                              workflowLevels.map((item, i) =>
                                i === idx ? { ...item, ...patch } : item,
                              ),
                            )
                          }
                          t={t}
                        />
                      );
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            </Tabs.Content>

            <Tabs.Content value="livePreview" className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-border bg-surface p-2">
                <span className="text-text-muted">{t('studio.previewNotice')}</span>
                <div className="flex items-center border border-border" role="group" aria-label={t('app.languageLabel')}>
                  {SUPPORTED_LANGUAGES.map((l, idx) => (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={previewLang === l}
                      onClick={() => setPreviewLang(l)}
                      className={`px-2 py-1 uppercase ${idx > 0 ? 'border-l border-border' : ''} ${
                        previewLang === l ? 'bg-primary font-semibold text-white' : 'bg-bg'
                      }`}
                    >
                      {l === 'en' ? 'EN' : l === 'ta' ? 'தமிழ்' : 'हिन्दी'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-white p-4">
                <StyledRjsfForm
                  schema={applyLabelsToSchema(
                    compiledPackage.formSchema,
                    resolveLabelsForLanguage(
                      compiledPackage.labels as Record<string, Record<string, string>>,
                      previewLang,
                    ),
                  )}
                  uiSchema={compiledPackage.uiSchema}
                  formContext={{ formCode: model.code }}
                  validator={rjsfValidator}
                  onSubmit={() => undefined}
                >
                  <></>
                </StyledRjsfForm>
              </div>
            </Tabs.Content>

            <Tabs.Content value="dataModel" className="space-y-3 text-xs">
              {!previewPlan ? (
                <div className="space-y-2 border border-border bg-surface p-3">
                  <p className="text-text-muted">{t('studio.previewRunPrompt')}</p>
                  <button
                    type="button"
                    onClick={() => void runPreview()}
                    className="border border-primary bg-bg px-3 py-1 font-medium text-primary"
                  >
                    {t('hub.previewBtn')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {previewPlan.ir ? (
                    <>
                      <div className="flex flex-wrap gap-4 border border-border bg-surface p-2 font-mono">
                        <span>
                          {t('studio.dataModelTable')}: <strong>{previewPlan.ir.tableName}</strong>
                        </span>
                        <span>
                          {t('studio.dataModelGeneration')}: <strong>g{previewPlan.ir.generation}</strong>
                        </span>
                      </div>
                      <table className="w-full border-collapse border border-border text-left">
                        <thead>
                          <tr className="border-b border-border bg-surface">
                            <th className="p-2">{t('studio.dataModelColField')}</th>
                            <th className="p-2">{t('studio.dataModelColColumn')}</th>
                            <th className="p-2">{t('studio.dataModelColType')}</th>
                            <th className="p-2">{t('studio.dataModelColRequired')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previewPlan.ir.fields.map((f) => (
                            <tr key={f.key} className="border-b border-border">
                              <td className="p-2 font-mono">{f.key}</td>
                              <td className="p-2 font-mono">{f.column}</td>
                              <td className="p-2 font-mono">{f.type}</td>
                              <td className="p-2">{f.required ? 'NOT NULL' : 'NULL'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  ) : null}
                  <pre tabIndex={0} className="max-h-64 overflow-auto border border-border bg-surface p-3 font-mono text-[11px]">
                    {previewPlan.ddl.join('\n\n')}
                  </pre>
                </div>
              )}
            </Tabs.Content>

            <Tabs.Content value="changes" className="space-y-3 text-xs">
              {!previewPlan ? (
                <div className="space-y-2 border border-border bg-surface p-3">
                  <p className="text-text-muted">{t('studio.previewRunPrompt')}</p>
                  <button
                    type="button"
                    onClick={() => void runPreview()}
                    className="border border-primary bg-bg px-3 py-1 font-medium text-primary"
                  >
                    {t('hub.previewBtn')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="border border-border bg-surface p-2 font-medium">
                    {previewPlan.diff.classification === 'breaking'
                      ? t('hub.diffBreaking')
                      : previewPlan.diff.classification === 'safe'
                        ? t('hub.diffSafe')
                        : t('hub.diffInitial')}
                  </div>
                  {!previewPlan.diff.changes || previewPlan.diff.changes.length === 0 ? (
                    <p className="text-text-muted">{t('studio.changesEmpty')}</p>
                  ) : (
                    <table className="w-full border-collapse border border-border text-left">
                      <thead>
                        <tr className="border-b border-border bg-surface">
                          <th className="p-2">{t('studio.changesColKind')}</th>
                          <th className="p-2">{t('studio.changesColPath')}</th>
                          <th className="p-2">{t('studio.changesColSafety')}</th>
                          <th className="p-2">{t('studio.changesColDetail')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewPlan.diff.changes.map((c, idx) => (
                          <tr key={idx} className="border-b border-border">
                            <td className="p-2 font-mono">{c.kind}</td>
                            <td className="p-2 font-mono">{c.path}</td>
                            <td className={`p-2 font-medium ${c.safe ? 'text-success' : 'text-error'}`}>
                              {c.safe ? 'safe' : 'breaking'}
                            </td>
                            <td className="p-2">{c.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </Tabs.Content>

            <Tabs.Content value="datasources" className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-2 border border-border bg-surface p-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ds-code" className="block font-medium">
                    {t('studio.dsCode')}
                  </label>
                  <input
                    id="ds-code"
                    value={dsCode}
                    onChange={(e) => setDsCode(e.target.value)}
                    className="mt-1 w-full border border-border bg-bg px-2 py-1 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ds-name" className="block font-medium">
                    {t('studio.dsName')}
                  </label>
                  <input
                    id="ds-name"
                    value={dsName}
                    onChange={(e) => setDsName(e.target.value)}
                    className="mt-1 w-full border border-border bg-bg px-2 py-1"
                  />
                </div>
                <div>
                  <label htmlFor="ds-kind" className="block font-medium">
                    {t('studio.dsKind')}
                  </label>
                  <select
                    id="ds-kind"
                    value={dsKind}
                    onChange={(e) => setDsKind(e.target.value as 'static_list' | 'csv' | 'rest')}
                    className="mt-1 w-full border border-border bg-bg px-2 py-1"
                  >
                    <option value="csv">csv</option>
                    <option value="rest">rest</option>
                    <option value="static_list">static_list</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ds-ttl" className="block font-medium">
                    {t('studio.dsTtl')}
                  </label>
                  <input
                    id="ds-ttl"
                    type="number"
                    min={1}
                    value={dsTtl}
                    onChange={(e) => setDsTtl(Number(e.target.value) || 300)}
                    className="mt-1 w-full border border-border bg-bg px-2 py-1"
                  />
                </div>
                {dsKind === 'rest' ? (
                  <div className="sm:col-span-2">
                    <label htmlFor="ds-url" className="block font-medium">
                      {t('studio.dsUrl')}
                    </label>
                    <input
                      id="ds-url"
                      value={dsUrl}
                      onChange={(e) => setDsUrl(e.target.value)}
                      className="mt-1 w-full border border-border bg-bg px-2 py-1 font-mono"
                    />
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <label htmlFor="ds-csv" className="block font-medium">
                      {t('studio.dsCsv')}
                    </label>
                    <textarea
                      id="ds-csv"
                      rows={3}
                      value={dsCsv}
                      onChange={(e) => setDsCsv(e.target.value)}
                      className="mt-1 w-full border border-border bg-bg p-2 font-mono"
                    />
                  </div>
                )}
                <div className="sm:col-span-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => void createDatasource()}
                    className="bg-primary px-3 py-1.5 font-medium text-white"
                  >
                    {t('studio.dsCreate')}
                  </button>
                  {dsMsg ? <span className="text-text-muted">{dsMsg}</span> : null}
                </div>
              </div>

              {datasourcesQuery.data && datasourcesQuery.data.items.length === 0 ? (
                <p className="text-text-muted">{t('studio.dsEmpty')}</p>
              ) : (
                <ul className="space-y-1">
                  {(datasourcesQuery.data?.items ?? []).map((ds) => (
                    <li
                      key={ds.id}
                      className="flex items-center justify-between border border-border bg-bg p-2"
                    >
                      <span>
                        <strong className="font-mono">{ds.code}</strong> — {ds.name} ({ds.kind}, TTL {ds.cache_ttl_seconds}s)
                      </span>
                      <button
                        type="button"
                        aria-label={`${t('studio.removeField')}: ${ds.code}`}
                        onClick={() => void deleteDatasource(ds.id)}
                        className="border border-border p-1 text-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Tabs.Content>
          </Tabs.Root>
        </section>

        {/* Right: Field Property Inspector */}
        <aside className="rounded-[var(--radius)] border border-border bg-bg p-4 lg:col-span-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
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

              {selectedField.kind === 'file' ? (
                <div>
                  <label htmlFor="insp-file-max" className="block font-medium">
                    {t('studio.fieldFileMaxMb')}
                  </label>
                  <input
                    id="insp-file-max"
                    type="number"
                    min={1}
                    max={10}
                    value={selectedField.file?.maxSizeMb ?? 5}
                    onChange={(e) =>
                      updateSelected({
                        file: {
                          accept: selectedField.file?.accept ?? ['application/pdf', 'image/png', 'image/jpeg'],
                          maxSizeMb: Math.min(10, Math.max(1, Number(e.target.value) || 5)),
                        },
                      })
                    }
                    className="mt-1 w-full border border-border px-2 py-1"
                  />
                </div>
              ) : null}

              {selectedField.kind === 'datasource' ? (
                <div>
                  <label htmlFor="insp-ds-code" className="block font-medium">
                    {t('studio.fieldDatasourceCode')}
                  </label>
                  <input
                    id="insp-ds-code"
                    value={selectedField.datasource?.datasourceCode ?? ''}
                    onChange={(e) =>
                      updateSelected({
                        datasource: {
                          datasourceCode: e.target.value,
                          valueField: selectedField.datasource?.valueField ?? 'value',
                          labelField: selectedField.datasource?.labelField ?? 'label',
                        },
                      })
                    }
                    className="mt-1 w-full border border-border px-2 py-1 font-mono"
                  />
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
          <pre tabIndex={0} className="mt-2 overflow-x-auto bg-bg p-2 font-mono">{previewPlan.ddl.join('\n')}</pre>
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
      <Dialog.Root
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleteOpen(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-md">
            <Dialog.Title className="text-base font-semibold text-[#8F1D1D]">
              {t('hub.deleteDialogTitle')}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-[#4A5473]">
              {t('hub.deleteDialogBody', { name: model.name, code: model.code })}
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
                onClick={() => setDeleteOpen(false)}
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
