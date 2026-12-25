import { fileURLToPath } from 'node:url'

import { type Alias, defaultClientConditions, defaultServerConditions } from 'vite'
import { type TestUserConfig, type UserWorkspaceConfig, defineProject } from 'vitest/config'

/**
 * The export condition that points each `@hux/*` package at its TypeScript source. Only Vitest asks
 * for it; Next, tsc, and Node resolve `dist` as before.
 */
export const SOURCE_CONDITION = '@hux/source'

/**
 * What `DATABASE_URL` is set to inside every test worker, whatever the shell or `.env.local` says.
 * `.invalid` never resolves, so code that reads the variable without being mocked fails at once
 * instead of reaching the development database.
 */
export const GUARD_DATABASE_URL = 'postgres://hux-test-guard.invalid:1/never'

/** The `@hux/logger` level in test workers when `LOG_LEVEL` is not set where the tests are run. */
export const DEFAULT_LOG_LEVEL = 'fatal'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const EMPTY_MODULE = here('./stubs/empty.ts')
const GLOBAL_SETUP = here('./global-setup.ts')

export interface HuxProjectOptions {
  /** A project name, needed when a workspace has more than one project */
  name?: string
  /** Start the Postgres container for this project */
  database: boolean
  /** Defaults to `node` */
  environment?: 'node' | 'jsdom'
  /** Test file globs, relative to the workspace */
  include: string[]
  setupFiles?: string[]
  /** Aliases tried before the shared ones */
  alias?: Alias[]
  /**
   * Dependencies Vitest transforms instead of handing to Node: one that imports a stylesheet, which
   * Node cannot load, such as `@platejs/math` importing KaTeX's CSS.
   */
  inlineDeps?: (string | RegExp)[]
}

/**
 * The Vitest config every workspace starts from: `@hux/*` from source, `server-only` and
 * `client-only` stubbed, the automatic JSX runtime, quiet logs, the guard `DATABASE_URL`, and the
 * Postgres container when `database` is true.
 */
export function defineHuxProject(options: HuxProjectOptions): UserWorkspaceConfig {
  const test: TestUserConfig = {
    name: options.name,
    environment: options.environment ?? 'node',
    include: options.include,
    setupFiles: options.setupFiles,
    ...(options.inlineDeps ? { server: { deps: { inline: options.inlineDeps } } } : {}),
    globalSetup: options.database ? [GLOBAL_SETUP] : [],
    env: {
      DATABASE_URL: GUARD_DATABASE_URL,
      // Quiet unless the person running the tests asks for a level, as in `LOG_LEVEL=debug`.
      LOG_LEVEL: process.env.LOG_LEVEL ?? DEFAULT_LOG_LEVEL,
    },
  }

  return defineProject({
    oxc: { jsx: { runtime: 'automatic' } },
    // Only a project that inlines a dependency loads its stylesheets. Tests draw no styles, so
    // such a stylesheet is read with no PostCSS: the app's Tailwind plugin does not load under
    // Vitest. Every other project keeps Vite's own PostCSS lookup.
    ...(options.inlineDeps ? { css: { postcss: { plugins: [] } } } : {}),
    resolve: {
      conditions: [SOURCE_CONDITION, ...defaultClientConditions],
      alias: [
        ...(options.alias ?? []),
        { find: /^server-only$/, replacement: EMPTY_MODULE },
        { find: /^client-only$/, replacement: EMPTY_MODULE },
      ],
    },
    ssr: {
      resolve: {
        conditions: [SOURCE_CONDITION, ...defaultServerConditions],
      },
    },
    test,
  })
}
