import { compileFormPackage } from '@formflow/schema-compiler';
import {
  compileBuilderModelToPackage,
  parsePackageToBuilderModel,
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
});
