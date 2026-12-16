import { nextJsConfig } from '@hux/eslint/next-js'

export default [
  ...nextJsConfig,
  {
    ignores: [
      '.next/**',
      'next-env.d.ts',
      'eslint.config.js',
      'postcss.config.mjs',
      'src/components/ui/**',
      'src/components/editor/**',
    ],
  },
  {
    // Test helpers stay out of the app: only tests and test/ may import them.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@hux/testing', '@hux/testing/*', '@hux/*/testing', '**/test/*'],
              message: 'Test helpers are for test files only.',
            },
          ],
        },
      ],
    },
  },
]
