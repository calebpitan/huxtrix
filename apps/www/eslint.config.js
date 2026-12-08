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
]
