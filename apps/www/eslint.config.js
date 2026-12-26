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
    // A preview holds its file in memory until it is revoked, so one module makes and revokes them
    // all and can account for each. src/components/images/previews.test.tsx also scans the folders
    // ignored above.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/images/previews.ts', 'src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'URL',
          property: 'createObjectURL',
          message: 'Make previews with createPreview from @/components/images/previews.',
        },
        {
          object: 'URL',
          property: 'revokeObjectURL',
          message: 'Release previews through @/components/images/previews.',
        },
      ],
    },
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
