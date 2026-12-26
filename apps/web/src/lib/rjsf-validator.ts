import { customizeValidator } from '@rjsf/validator-ajv8';

export const rjsfValidator = customizeValidator({
  ajvOptionsOverrides: {
    keywords: [
      'x-storage',
      'x-relation',
      'x-mask',
      'x-datasource',
      'x-visible-when',
    ],
  },
});
