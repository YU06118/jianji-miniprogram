module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/miniprogram'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          types: ['jest', 'miniprogram-api-typings'],
        },
      },
    ],
  },
  collectCoverageFrom: [
    'miniprogram/utils/**/*.ts',
    'miniprogram/services/**/*.ts',
    '!miniprogram/**/__tests__/**',
  ],
  coverageThreshold: {
    global: {
      statements: 70,
      branches: 62,
      functions: 55,
      lines: 70,
    },
  },
};
