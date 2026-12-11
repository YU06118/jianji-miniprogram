module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: {
    es2020: true,
    node: true,
    jest: true,
  },
  globals: {
    wx: 'readonly',
    App: 'readonly',
    Page: 'readonly',
    Component: 'readonly',
    Behavior: 'readonly',
    getApp: 'readonly',
    getCurrentPages: 'readonly',
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    'no-console': ['warn', { allow: ['warn', 'error'] }],
  },
  ignorePatterns: ['node_modules/', 'miniprogram_npm/', 'coverage/', 'miniprogram-1/'],
  overrides: [
    {
      // 云函数与脚本是纯 CommonJS、无类型声明，无法类型感知，退化为语法级 + 异步正确性规则
      files: ['cloudfunctions/**/*.js', 'scripts/**/*.js'],
      env: {
        node: true,
        es2020: true,
      },
      globals: {
        wx: 'off',
      },
      rules: {
        'no-undef': 'error',
        '@typescript-eslint/no-var-requires': 'off',
        '@typescript-eslint/no-unused-vars': 'off',
        'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
        'require-await': 'error',
        'no-return-await': 'error',
        'no-promise-executor-return': 'error',
        'no-async-promise-executor': 'error',
        'prefer-promise-reject-errors': 'error',
        'no-console': 'off',
      },
    },
  ],
};
