import { compileFormPackage, parseYamlPackage } from '../src/index.js';

const baseWorkflow = {
  levels: [{ level: 1, name: 'Level 1 Review', designationCode: 'reviewer' }],
};

describe('@formflow/schema-compiler', () => {
  it('compiles a minimal JSON Schema and auto-generates uiSchema and English labels', () => {
    const result = compileFormPackage({
      manifest: { specVersion: '0.1.0', code: 'permit01', name: 'Site Permit', version: 1 },
      formSchema: {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        additionalProperties: false,
        required: ['applicant_name'],
        properties: {
          applicant_name: { type: 'string', maxLength: 100 },
          requested_days: { type: 'integer', minimum: 1, maximum: 30 },
        },
      },
      workflow: baseWorkflow,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.plan.ir.physicalTable).toBe('f_permit01_g1');
    expect(result.plan.ir.generation).toBe(1);
    expect(result.plan.ir.uiSchema).toBeDefined();
    expect(result.plan.ir.labels.en['field.applicant_name.label']).toBe('Applicant Name');
    expect(result.plan.ir.labels.en['field.requested_days.label']).toBe('Requested Days');

    const ddl = result.plan.ddl.join('\n');
    expect(ddl).toContain('CREATE TABLE "forms"."f_permit01_g1"');
    expect(ddl).toContain('"tenant_id" uuid NOT NULL');
    expect(ddl).toContain('"c_applicant_name" varchar(100) NOT NULL');
    expect(ddl).toContain('"c_requested_days" integer');
    expect(ddl).toContain('ENABLE ROW LEVEL SECURITY');
    expect(ddl).toContain('FORCE ROW LEVEL SECURITY');
    expect(ddl).toContain('CREATE POLICY "tenant_isolation" ON "forms"."f_permit01_g1"');
    expect(ddl).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON "forms"."f_permit01_g1" TO "formflow_app"');

    expect(result.plan.routes.length).toBeGreaterThanOrEqual(5);
    expect(result.plan.openApi.paths['/api/v1/forms/permit01/submissions']).toBeDefined();
  });

  it('compiles a full package with x-relation allowlist and child table with forced RLS', () => {
    const result = compileFormPackage({
      manifest: { specVersion: '0.1.0', code: 'grant01', name: 'Equipment Grant', version: 1 },
      formSchema: {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        additionalProperties: false,
        required: ['department_id', 'status_kind'],
        properties: {
          department_id: {
            type: 'string',
            format: 'uuid',
            'x-relation': { table: 'departments', column: 'id' },
          },
          status_kind: {
            type: 'string',
            enum: ['new', 'renewal'],
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['item_name'],
              properties: {
                item_name: { type: 'string', maxLength: 80 },
                cost: { type: 'number', 'x-storage': { precision: 12, scale: 2 } },
              },
            },
          },
        },
      },
      workflow: baseWorkflow,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const ddl = result.plan.ddl.join('\n');
    expect(ddl).toContain('REFERENCES "public"."departments"("id")');
    expect(ddl).toContain('CHECK ("c_status_kind" IN (\'new\', \'renewal\'))');
    expect(ddl).toContain('CREATE TABLE "forms"."f_grant01_g1_items"');
    expect(ddl).toContain('"parent_id" uuid NOT NULL REFERENCES "forms"."f_grant01_g1"("id") ON DELETE CASCADE');
    expect(ddl).toContain('ALTER TABLE "forms"."f_grant01_g1_items" ENABLE ROW LEVEL SECURITY');
    expect(ddl).toContain('ALTER TABLE "forms"."f_grant01_g1_items" FORCE ROW LEVEL SECURITY');
    expect(ddl).toContain('CREATE POLICY "tenant_isolation" ON "forms"."f_grant01_g1_items"');
    expect(ddl).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON "forms"."f_grant01_g1_items" TO "formflow_app"');
  });

  it('classifies additive vs breaking changes accurately', () => {
    const v1 = compileFormPackage({
      manifest: { specVersion: '0.1.0', code: 'grant01', name: 'Grant', version: 1 },
      formSchema: {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        additionalProperties: false,
        required: ['title'],
        properties: {
          title: { type: 'string', maxLength: 100 },
        },
      },
      workflow: baseWorkflow,
    });
    expect(v1.ok).toBe(true);
    if (!v1.ok) return;

    // Additive: optional field added
    const v2Safe = compileFormPackage(
      {
        manifest: { specVersion: '0.1.0', code: 'grant01', name: 'Grant', version: 2 },
        formSchema: {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          additionalProperties: false,
          required: ['title'],
          properties: {
            title: { type: 'string', maxLength: 150 },
            notes: { type: 'string', maxLength: 200 },
          },
        },
        workflow: baseWorkflow,
      },
      v1.plan.ir,
    );
    expect(v2Safe.ok).toBe(true);
    if (!v2Safe.ok) return;
    expect(v2Safe.plan.diff.classification).toBe('safe');
    expect(v2Safe.plan.ir.generation).toBe(1);
    expect(v2Safe.plan.ddl.join('\n')).toContain('ADD COLUMN "c_notes" varchar(200)');

    // Breaking: type changed
    const v3Break = compileFormPackage(
      {
        manifest: { specVersion: '0.1.0', code: 'grant01', name: 'Grant', version: 3 },
        formSchema: {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          additionalProperties: false,
          required: ['title'],
          properties: {
            title: { type: 'integer' },
          },
        },
        workflow: baseWorkflow,
      },
      v1.plan.ir,
    );
    expect(v3Break.ok).toBe(true);
    if (!v3Break.ok) return;
    expect(v3Break.plan.diff.classification).toBe('breaking');
    expect(v3Break.plan.ir.generation).toBe(2);
    expect(v3Break.plan.ir.physicalTable).toBe('f_grant01_g2');
    expect(v3Break.plan.ddl.join('\n')).toContain('CREATE TABLE "forms"."f_grant01_g2"');
  });

  it('normalizes YAML packages safely', () => {
    const yamlText = `
manifest:
  specVersion: "0.1.0"
  code: yaml01
  name: YAML Form
  version: 1
formSchema:
  type: object
  additionalProperties: false
  properties:
    full_name:
      type: string
`;
    const parsed = parseYamlPackage(yamlText);
    expect(parsed.ok).toBe(true);
  });

  describe('Fault-injection & hostile inputs', () => {
    it('rejects SQL injection in field keys, unicode lookalikes, and reserved words', () => {
      const res = compileFormPackage({
        manifest: { specVersion: '0.1.0', code: 'sec01', name: 'Sec Test', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            'amt; DROP TABLE tenants;--': { type: 'string' },
            'аmount': { type: 'string' }, // Cyrillic 'а'
            select: { type: 'string' }, // PostgreSQL reserved word
          },
        },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.errors.some((e) => e.path.includes('DROP TABLE'))).toBe(true);
      expect(res.errors.some((e) => e.path.includes('аmount'))).toBe(true);
      expect(res.errors.some((e) => e.path.includes('select') && e.code === 'E_RESERVED_IDENTIFIER')).toBe(true);
    });

    it('rejects SQL injection and invalid names in x-storage.column', () => {
      const res = compileFormPackage({
        manifest: { specVersion: '0.1.0', code: 'sec02', name: 'Sec Test', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            amount: {
              type: 'integer',
              'x-storage': { column: 'c_amt; DROP TABLE tenants;--' },
            },
            bad_prefix: {
              type: 'string',
              'x-storage': { column: 'no_prefix' },
            },
          },
        },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.errors.some((e) => e.path === '/properties/amount/x-storage/column')).toBe(true);
      expect(res.errors.some((e) => e.path === '/properties/bad_prefix/x-storage/column')).toBe(true);
    });

    it('rejects disallowed x-relation targets like users, refresh_tokens, audit_logs', () => {
      const res = compileFormPackage({
        manifest: { specVersion: '0.1.0', code: 'sec03', name: 'Sec Test', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            user_ref: { type: 'string', 'x-relation': { table: 'refresh_tokens', column: 'id' } },
            audit_ref: { type: 'string', 'x-relation': { table: 'audit_logs', column: 'id' } },
          },
        },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.errors.filter((e) => e.code === 'E_RELATION_FORBIDDEN')).toHaveLength(2);
    });

    it('rejects unsupported constructs with exact JSON-Pointer paths', () => {
      const res = compileFormPackage({
        manifest: { specVersion: '0.1.0', code: 'unsup01', name: 'Unsupported', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            choice: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
            ext: { type: 'string', 'x-datasource': { connector: 'pg', lookup: 'states' } },
            remote: { $ref: 'https://evil.example.com/schema.json' },
            dyn: { type: 'object', patternProperties: { '^S_': { type: 'string' } } },
          },
        },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.errors.some((e) => e.path === '/properties/choice/oneOf')).toBe(true);
      expect(res.errors.some((e) => e.code === 'E_INVALID_X_DATASOURCE')).toBe(true);
      expect(res.errors.some((e) => e.path === '/properties/remote/$ref')).toBe(true);
      expect(res.errors.some((e) => e.path === '/properties/dyn/patternProperties')).toBe(true);
    });

    it('compiles x-file and x-datasource fields into IR and uuid/varchar columns', () => {
      const res = compileFormPackage({
        manifest: { specVersion: '0.1.0', code: 'p10a01', name: 'P10A', version: 1 },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['doc_id', 'district'],
          properties: {
            doc_id: {
              type: 'string',
              format: 'uuid',
              'x-file': { accept: ['application/pdf', 'image/png'], maxSizeMb: 5 },
            },
            district: {
              type: 'string',
              'x-datasource': { datasourceCode: 'districts', valueField: 'value', labelField: 'label' },
            },
          },
        },
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const docField = res.plan.ir.fields.find((f) => f.key === 'doc_id');
      const dsField = res.plan.ir.fields.find((f) => f.key === 'district');
      expect(docField?.type).toBe('uuid');
      expect(docField?.file?.maxSizeMb).toBe(5);
      expect(dsField?.datasource?.datasourceCode).toBe('districts');
    });

    it('rejects oversized (>1 MB) and deeply nested (>8 levels) payloads', () => {
      const huge = 'x'.repeat(1_100_000);
      const hugeRes = compileFormPackage(huge);
      expect(hugeRes.ok).toBe(false);
      if (!hugeRes.ok) {
        expect(hugeRes.errors[0]?.code).toBe('E_PACKAGE_TOO_LARGE');
      }

      // Build 10-level nested object
      let deep: Record<string, unknown> = { type: 'string' };
      for (let i = 0; i < 10; i++) {
        deep = { type: 'object', properties: { nested: deep } };
      }
      const deepRes = compileFormPackage({
        manifest: { specVersion: '0.1.0', code: 'deep01', name: 'Deep', version: 1 },
        formSchema: deep,
      });
      expect(deepRes.ok).toBe(false);
      if (!deepRes.ok) {
        expect(deepRes.errors[0]?.code).toBe('E_MAX_DEPTH_EXCEEDED');
      }
    });
  });

  describe('Multilingual Label Coverage Gate (P8)', () => {
    it('passes when all declared languages (en, ta, hi) have complete non-empty labels', () => {
      const res = compileFormPackage({
        manifest: {
          specVersion: '0.1.0',
          code: 'ml01',
          name: 'Multilingual Form',
          version: 1,
          languages: ['en', 'ta', 'hi'],
        },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { full_name: { type: 'string', maxLength: 80 } },
        },
        labels: {
          en: { 'form.title': 'Multilingual Form', 'field.full_name.label': 'Full Name' },
          ta: { 'form.title': 'பன்மொழி படிவம்', 'field.full_name.label': 'முழு பெயர்' },
          hi: { 'form.title': 'बहुभाषी फॉर्म', 'field.full_name.label': 'पूरा नाम' },
        },
      });
      expect(res.ok).toBe(true);
    });

    it('rejects missing or whitespace-only translations with E_MISSING_LABEL_KEY', () => {
      const res = compileFormPackage({
        manifest: {
          specVersion: '0.1.0',
          code: 'ml02',
          name: 'Incomplete',
          version: 1,
          languages: ['en', 'ta'],
        },
        formSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { full_name: { type: 'string' } },
        },
        labels: {
          en: { 'form.title': 'Incomplete', 'field.full_name.label': '   ' },
          ta: { 'form.title': 'படிவம்' },
        },
      });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.errors.some((e) => e.path === '/labels/en/field.full_name.label')).toBe(true);
      expect(res.errors.some((e) => e.path === '/labels/ta/field.full_name.label')).toBe(true);
    });
  });
});
