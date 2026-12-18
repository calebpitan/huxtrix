import { defineHuxProject } from '@hux/testing/vitest'

import { mergeConfig } from 'vitest/config'

// The tests call `initAuth`'s own handlers. `next-auth` imports `next/server` with no extension,
// which only Next's bundler resolves: Vitest inlines `next-auth` so that the alias below applies to
// its imports too.
export default mergeConfig(
  defineHuxProject({
    database: true,
    include: ['src/**/*.test.ts'],
    alias: [{ find: /^next\/(server|headers|navigation)$/, replacement: 'next/$1.js' }],
  }),
  { test: { server: { deps: { inline: ['next-auth'] } } } },
)
