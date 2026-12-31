module.exports = {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  rootDir: '.',
  extensionsToTreatAsEsm: ['.ts'],
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@formflow/form-package-spec$': '<rootDir>/../form-package-spec/src/index.ts',
    '^@formflow/schema-compiler$': '<rootDir>/../schema-compiler/src/index.ts',
    '^@formflow/shared$': '<rootDir>/../shared/src/index.ts',
    '^@formflow/workflow-verifier$': '<rootDir>/../workflow-verifier/src/index.ts',
  },
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true }],
  },
};
