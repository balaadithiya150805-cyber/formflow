import {
  buildPackageFiles,
  createPackageZip,
  getPackageZipFilename,
  parsePackageZip,
  parseStandaloneSchemaJson,
  slugifyFormCode,
  toFieldKey,
  toPublishableFormPackage,
  validatePackageBundle,
  type BuilderFormInput,
} from '../src/lib/json-package-builder';

describe('json-package-builder', () => {
  const sampleInput: BuilderFormInput = {
    name: 'Community Hall Booking',
    code: 'hallbook',
    version: 2,
    fields: [
      {
        id: 'f1',
        label: 'Applicant Name',
        type: 'text',
        key: 'applicant_name',
        required: true,
        choices: [],
        maxLength: 100,
        hideAfterSending: false,
      },
      {
        id: 'f2',
        label: 'Hall Category',
        type: 'dropdown',
        key: 'hall_category',
        required: true,
        choices: ['Small', 'Medium', 'Large'],
      },
      {
        id: 'f3',
        label: 'Secret Reference',
        type: 'text',
        key: 'secret_ref',
        required: false,
        choices: [],
        hideAfterSending: true,
      },
      {
        id: 'f4',
        label: 'Guest Count',
        type: 'number',
        key: 'guest_count',
        required: true,
        choices: [],
        minimum: 10,
        maximum: 500,
      },
      {
        id: 'f5',
        label: 'Event Date',
        type: 'date',
        key: 'event_date',
        required: true,
        choices: [],
      },
      {
        id: 'f6',
        label: 'Agree to terms',
        type: 'checkbox',
        key: 'agree_terms',
        required: false,
        choices: [],
      },
    ],
    levels: [
      {
        id: 'l1',
        name: 'L1 Verification',
        designationCodes: ['L1_OFFICER'],
        condition: 'always',
        dueDays: 3,
      },
    ],
  };

  it('slugifies form codes and generates safe field keys', () => {
    expect(slugifyFormCode('Community Hall Booking 2026!')).toBe('communityhal');
    expect(toFieldKey('Full Name (Applicant)')).toBe('full_name_applicant');
    expect(toFieldKey('123 Code')).toBe('f_123_code');
  });

  it('generates valid manifest, formSchema, workflow, and labels/en.json files', () => {
    const bundle = buildPackageFiles(sampleInput);
    expect(validatePackageBundle(bundle)).toEqual([]);

    expect(bundle.manifest.code).toBe('hallbook');
    expect(bundle.manifest.version).toBe(2);
    expect(bundle.manifest.files).toEqual([
      'manifest.json',
      'form.schema.json',
      'workflow.json',
      'labels/en.json',
    ]);

    const props = bundle.formSchema.properties as Record<string, Record<string, unknown>>;
    expect(props.hall_category?.enum).toEqual(['Small', 'Medium', 'Large']);
    expect(props.secret_ref?.['x-mask']).toBe('full');
    expect(props.guest_count?.minimum).toBe(10);
    expect(props.guest_count?.maximum).toBe(500);
    expect(props.event_date?.format).toBe('date');
    expect(props.agree_terms?.type).toBe('boolean');

    expect(bundle.workflow.levels).toHaveLength(1);
    expect(bundle.workflow.levels[0]?.designationCode).toBe('L1_OFFICER');
    expect(bundle.workflow.levels[0]?.dueDays).toBe(3);

    expect(bundle.labelsEn['form.title']).toBe('Community Hall Booking');
    expect(bundle.labelsEn['field.hall_category.label']).toBe('Hall Category');
    expect(bundle.labelsEn['field.hall_category.option.1']).toBe('Small');
  });

  it('round-trips cleanly through ZIP creation and parsing', () => {
    const bundle = buildPackageFiles(sampleInput);
    expect(getPackageZipFilename(bundle)).toBe('hallbook-v2.zip');

    const zipBytes = createPackageZip(bundle);
    expect(zipBytes.byteLength).toBeGreaterThan(0);

    const parsed = parsePackageZip(zipBytes);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bundle.manifest.code).toBe('hallbook');
      expect(parsed.bundle.manifest.name).toBe('Community Hall Booking');
      expect(Object.keys(parsed.bundle.formSchema.properties as object)).toHaveLength(6);
      expect(parsed.bundle.workflow.levels[0]?.name).toBe('L1 Verification');
    }
  });

  it('reports clear errors for malformed ZIP archives', () => {
    const parsed = parsePackageZip(new Uint8Array([1, 2, 3, 4]));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.issues[0]?.message).toMatch(/ZIP/i);
    }
  });

  it('converts bundle to strict publishable FormFlow payload', () => {
    const bundle = buildPackageFiles(sampleInput);
    const payload = toPublishableFormPackage(bundle) as {
      manifest: Record<string, unknown>;
      workflow: { levels: Array<Record<string, unknown>> };
    };
    expect(Object.keys(payload.manifest)).not.toContain('generatedAt');
    expect(Object.keys(payload.workflow.levels[0] ?? {})).not.toContain('dueDays');
    expect(payload.workflow.levels[0]?.level).toBe(1);
    expect(payload.workflow.levels[0]?.designationCode).toBe('L1_OFFICER');
  });

  it('parses standalone JSON schema files with clean defaults', () => {
    const schemaJson = JSON.stringify({
      title: 'Parking Pass',
      type: 'object',
      required: ['vehicle_no'],
      properties: {
        vehicle_no: { type: 'string', title: 'Vehicle Number' },
      },
    });
    const res = parseStandaloneSchemaJson(schemaJson, 'parking.json');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.bundle.manifest.name).toBe('Parking Pass');
      expect(res.bundle.manifest.code).toBe('parkingpass');
      expect(res.bundle.labelsEn['field.vehicle_no.label']).toBe('Vehicle Number');
    }
  });
});
