import { fileURLToPath } from 'node:url'

import { defineHuxProject } from '@hux/testing/vitest'

import type { Alias } from 'vite'
import { defineConfig } from 'vitest/config'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

// The same imports Next resolves: `@/` from tsconfig.json, and SVGs the way the SVGR rules in
// next.config.ts turn them into components (or, with `?url`, into a URL).
const alias: Alias[] = [
  { find: /^.+\.svg\?url$/, replacement: path('./test/stubs/svg-url.ts') },
  { find: /^.+\.svg$/, replacement: path('./test/stubs/svg.tsx') },
  { find: /^@\/public\/(.*)$/, replacement: `${path('./public')}/$1` },
  { find: /^@\/(.*)$/, replacement: `${path('./src')}/$1` },
]

export default defineConfig({
  test: {
    projects: [
      // Pure modules and server code, with the Postgres container.
      defineHuxProject({
        name: 'node',
        database: true,
        include: ['src/**/*.test.ts'],
        alias,
      }),
      // Hooks and components in jsdom. No container, so these run without Docker.
      defineHuxProject({
        name: 'dom',
        database: false,
        environment: 'jsdom',
        include: ['src/**/*.test.tsx'],
        setupFiles: [path('./test/setup-dom.ts')],
        alias,
        // The editor walk loads the real math kit, and @platejs/math imports KaTeX's stylesheet.
        inlineDeps: [/@platejs\/math/],
      }),
    ],
  },
})
