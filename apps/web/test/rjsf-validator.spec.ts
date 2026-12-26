import type { RJSFSchema } from '@rjsf/utils';
import { rjsfValidator } from '../src/lib/rjsf-validator.js';

describe('RJSF Validator with custom FormFlow x-* keywords', () => {
  it('validates a draft-07 schema containing x-storage, x-relation, and x-mask without errors', () => {
    const schema = {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      additionalProperties: false,
      required: ['applicant_name', 'pan_number', 'dept_id'],
      properties: {
        applicant_name: {
          type: 'string',
          maxLength: 100,
          'x-storage': { column: 'c_applicant_name', index: true },
        },
        pan_number: {
          type: 'string',
          maxLength: 20,
          'x-mask': 'last4',
        },
        dept_id: {
          type: 'string',
          format: 'uuid',
          'x-relation': { table: 'departments', column: 'id' },
        },
      },
    } as RJSFSchema;

    const validRes = rjsfValidator.validateFormData(
      {
        applicant_name: 'Asha',
        pan_number: 'ABCDE1234F',
        dept_id: '00000000-0000-0000-0000-000000000001',
      },
      schema,
    );
    expect(validRes.errors).toHaveLength(0);

    const invalidRes = rjsfValidator.validateFormData(
      { applicant_name: 'Asha' },
      schema,
    );
    expect(invalidRes.errors.length).toBeGreaterThan(0);
  });
});
