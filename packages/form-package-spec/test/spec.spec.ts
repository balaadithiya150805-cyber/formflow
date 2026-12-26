import {
  FORM_PACKAGE_SPEC_VERSION,
  PACKAGE_LIMITS,
  SAFE_RELATION_ALLOWLIST,
  manifestSchema,
  workflowSchema,
  xRelationSchema,
  xStorageSchema,
} from '../src/index.js';

describe('@formflow/form-package-spec', () => {
  it('validates a valid manifest and workflow definition', () => {
    const manifest = manifestSchema.parse({
      code: 'grant01',
      name: 'Equipment Grant',
      version: 1,
    });
    expect(manifest.specVersion).toBe(FORM_PACKAGE_SPEC_VERSION);
    expect(PACKAGE_LIMITS.MAX_PACKAGE_BYTES).toBe(1_048_576);

    const wf = workflowSchema.parse({
      levels: [{ level: 1, name: 'Initial Review', designationCode: 'reviewer' }],
    });
    expect(wf.levels[0]?.departmentScope).toBe('submission_department');
  });

  it('rejects hostile or malformed manifest form codes', () => {
    expect(() =>
      manifestSchema.parse({ code: 'bad_code;DROP', name: 'Bad', version: 1 }),
    ).toThrow();
    expect(() =>
      manifestSchema.parse({ code: 'UPPERCASE', name: 'Bad', version: 1 }),
    ).toThrow();
  });

  it('validates x-storage and x-relation shapes and defines safe allowlist', () => {
    expect(xStorageSchema.parse({ column: 'c_amount', precision: 14, scale: 2 })).toBeDefined();
    expect(xRelationSchema.parse({ table: 'departments', column: 'id' })).toBeDefined();
    expect(SAFE_RELATION_ALLOWLIST.departments).toContain('id');
    expect(SAFE_RELATION_ALLOWLIST.refresh_tokens).toBeUndefined();
  });
});
