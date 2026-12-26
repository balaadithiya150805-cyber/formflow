module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  testPathIgnorePatterns: ['\\.int\\.spec\\.ts$'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@formflow/shared$': '<rootDir>/../../packages/shared/src/index.ts',
    '^@formflow/form-package-spec$': '<rootDir>/../../packages/form-package-spec/src/index.ts',
    '^@formflow/schema-compiler$': '<rootDir>/../../packages/schema-compiler/src/index.ts',
    '^@formflow/workflow-engine$': '<rootDir>/../../packages/workflow-engine/src/index.ts',
    '^@formflow/workflow-verifier$': '<rootDir>/../../packages/workflow-verifier/src/index.ts',
  },
};
