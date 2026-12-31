import { compileFormPackage } from '@formflow/schema-compiler';
import { verifyWorkflowDefinition } from '@formflow/workflow-verifier';
import {
  compileBuilderModelToPackage,
  normalizeWorkflowLevels,
  parsePackageToBuilderModel,
  reorderWorkflowLevels,
  type FormBuilderModel,
} from '../src/index.js';

describe('@formflow/form-schema-builder', () => {
  const fullModel: FormBuilderModel = {
    code: 'studio01',
    name: 'Studio Full Form',
    version: 1,
    fields: [
      { id: '1', key: 'full_name', kind: 'text', label: 'Full Name', required: true, maxLength: 100 },
      { id: '2', key: 'bio', kind: 'textarea', label: 'Biography', help: 'Short summary', required: false },
      { id: '3', key: 'amount', kind: 'number', label: 'Amount', required: true, minimum: 1 },
      { id: '4', key: 'count', kind: 'integer', label: 'Count', required: false, minimum: 0, maximum: 50 },
      { id: '5', key: 'agree', kind: 'boolean', label: 'I Agree', required: true },
      { id: '6', key: 'dob', kind: 'date', label: 'Date of Birth', required: false },
      { id: '7', key: 'submitted_at', kind: 'date-time', label: 'Submitted At', required: false },
      { id: '8', key: 'category', kind: 'select', label: 'Category', required: true, enumValues: ['a', 'b'] },
      { id: '9', key: 'pan_no', kind: 'text', label: 'PAN', required: true, mask: 'last4' },
      {
        id: '10',
        key: 'dept_id',
        kind: 'relation',
        label: 'Department',
        required: true,
        relation: { table: 'departments', column: 'id' },
      },
      {
        id: '11',
        key: 'items',
        kind: 'group',
        label: 'Line Items',
        required: false,
        children: [
          { id: '11a', key: 'item_name', kind: 'text', label: 'Item Name', required: true, maxLength: 60 },
          { id: '11b', key: 'qty', kind: 'integer', label: 'Quantity', required: true, minimum: 1 },
        ],
      },
    ],
  };

  it('compiles every field type, relation, mask, and group into a valid package accepted by schema-compiler', () => {
    const pkg = compileBuilderModelToPackage(fullModel, {
      levels: [{ level: 1, name: 'Review', designationCode: 'CLERK', departmentScope: 'submission_department' }],
    });

    expect(pkg.labels?.en?.['field.full_name.label']).toBe('Full Name');
    expect(pkg.labels?.en?.['field.bio.help']).toBe('Short summary');
    expect((pkg.uiSchema as Record<string, unknown>)['ui:order']).toEqual(
      fullModel.fields.map((f) => f.key),
    );

    const compiled = compileFormPackage(pkg);
    expect(compiled.ok).toBe(true);
  });

  it('preserves drag-and-drop field order across JSON round-trip and reports warnings for raw-only constructs', () => {
    const reordered: FormBuilderModel = {
      code: 'ord01',
      name: 'Order Test',
      version: 1,
      fields: [
        { id: 'b', key: 'zeta_field', kind: 'text', label: 'Zeta', required: false },
        { id: 'a', key: 'alpha_field', kind: 'integer', label: 'Alpha', required: true },
      ],
    };

    const jsonRoundTrip = JSON.parse(JSON.stringify(compileBuilderModelToPackage(reordered)));
    jsonRoundTrip.formSchema.properties.zeta_field['x-storage'] = { column: 'c_zeta_field', index: true };

    const parsed = parsePackageToBuilderModel(jsonRoundTrip);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.model.fields.map((f) => f.key)).toEqual(['zeta_field', 'alpha_field']);
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings[0]?.path).toBe('/properties/zeta_field/x-storage');
  });

  it('normalizes and reorders 1..N workflow levels, syncs two-way JSON, and passes verifyWorkflowDefinition + compileFormPackage', () => {
    const initialLevels = [
      { level: 5, name: 'Clerk Check', designationCode: 'CLERK', departmentScope: 'submission_department' as const },
      { level: 9, name: 'Tahsildar Signoff', designationCode: 'TAHSILDAR', departmentScope: 'submission_department' as const },
      { level: 12, name: 'Collector Final', designationCode: 'COLLECTOR', departmentScope: 'any_department' as const },
    ];

    const normalized = normalizeWorkflowLevels(initialLevels);
    expect(normalized.map((l) => l.level)).toEqual([1, 2, 3]);

    const reordered = reorderWorkflowLevels(normalized, 2, 0);
    expect(reordered.map((l) => ({ level: l.level, code: l.designationCode }))).toEqual([
      { level: 1, code: 'COLLECTOR' },
      { level: 2, code: 'CLERK' },
      { level: 3, code: 'TAHSILDAR' },
    ]);

    const modelWithWorkflow: FormBuilderModel = {
      code: 'wf01',
      name: 'Workflow Test',
      version: 1,
      workflow: { levels: reordered },
      fields: [{ id: '1', key: 'applicant_name', kind: 'text', label: 'Applicant', required: true }],
    };

    const pkg = compileBuilderModelToPackage(modelWithWorkflow);
    expect(pkg.workflow?.levels.map((l) => l.level)).toEqual([1, 2, 3]);

    const compiled = compileFormPackage(pkg);
    expect(compiled.ok).toBe(true);

    const verified = verifyWorkflowDefinition(pkg.workflow!, { 1: 1, 2: 2, 3: 1 });
    expect(verified.ok).toBe(true);

    const roundTripped = parsePackageToBuilderModel(JSON.parse(JSON.stringify(pkg)));
    expect(roundTripped.ok).toBe(true);
    if (!roundTripped.ok) return;
    expect(roundTripped.model.workflow?.levels).toEqual(reordered);
  });

  it('satisfies structural round-trip equivalence (model -> pkg -> model -> pkg) across multilingual, group, and workflow models', () => {
    const models: FormBuilderModel[] = [
      {
        code: 'rt01',
        name: 'Roundtrip Basic',
        version: 1,
        languages: ['en', 'ta', 'hi'],
        labels: {
          en: { 'form.title': 'Roundtrip Basic', 'field.full_name.label': 'Full Name', 'field.age.label': 'Age' },
          ta: { 'form.title': 'தமிழ் தலைப்பு', 'field.full_name.label': 'முழு பெயர்', 'field.age.label': 'வயது' },
          hi: { 'form.title': 'हिंदी शीर्षक', 'field.full_name.label': 'पूरा नाम', 'field.age.label': 'आयु' },
        },
        workflow: {
          levels: [
            { level: 1, name: 'L1', designationCode: 'CLERK', departmentScope: 'submission_department' },
            { level: 2, name: 'L2', designationCode: 'TAHSILDAR', departmentScope: 'any_department' },
          ],
        },
        fields: [
          { id: 's1', key: 'full_name', kind: 'text', label: 'Full Name', required: true, maxLength: 80 },
          { id: 's2', key: 'age', kind: 'integer', label: 'Age', required: false, minimum: 18, maximum: 99 },
        ],
      },
      {
        code: 'rt02',
        name: 'Roundtrip Groups',
        version: 2,
        languages: ['en'],
        workflow: {
          levels: [{ level: 1, name: 'Only', designationCode: 'CLERK', departmentScope: 'submission_department' }],
        },
        fields: [
          { id: 'g0', key: 'status', kind: 'select', label: 'Status', required: true, enumValues: ['new', 'renew'] },
          {
            id: 'g1',
            key: 'members',
            kind: 'group',
            label: 'Members',
            required: false,
            children: [
              { id: 'c1', key: 'member_name', kind: 'text', label: 'Member Name', required: true, maxLength: 60 },
            ],
          },
        ],
      },
    ];

    for (const model of models) {
      const pkg1 = compileBuilderModelToPackage(model);
      const parsed = parsePackageToBuilderModel(JSON.parse(JSON.stringify(pkg1)));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;
      const pkg2 = compileBuilderModelToPackage(parsed.model);
      expect(pkg2).toEqual(pkg1);
    }
  });
});
