import { test as base } from 'vitest'

import {
  type TestDatabase,
  type TransactionOf,
  type Transactional,
  createTestDatabase,
  withRollback,
} from './database'

export interface DatabaseTestOptions<DB> {
  /** Opens the client for a test file's database, for example `datasource(url)` */
  open: (url: string) => DB
  /** Closes what `open` opened */
  close: (db: DB) => Promise<void>
}

export interface FileDatabase<DB> {
  /** The root handle on this file's database */
  db: DB
  /** The database itself: its name, URL, truncate, and drop */
  handle: TestDatabase
}

/**
 * Builds a Vitest `test` with three fixtures. Fixtures are lazy: a test gets only the ones it names.
 *
 * - `database` (once per file): a copy of the migrated template, opened with `open`, and dropped
 *   after the file.
 * - `tx` (rollback mode): a transaction on that database, rolled back after the test.
 * - `db` (commit mode): the root handle. Writes commit. Every table is truncated after the test.
 */
export function createDatabaseTest<DB extends Transactional<TransactionOf<DB>>>(
  options: DatabaseTestOptions<DB>,
) {
  return base.extend<{
    $file: { database: FileDatabase<DB> }
    $test: { db: DB; tx: TransactionOf<DB> }
  }>({
    database: [
      // Vitest reads a fixture's dependencies from this destructuring pattern, and requires one.
      // This fixture depends on nothing, so the pattern is empty.
      // eslint-disable-next-line no-empty-pattern
      async ({}, use) => {
        const handle = await createTestDatabase()
        const db = options.open(handle.url)
        try {
          await use({ db, handle })
        } finally {
          await options.close(db)
          await handle.drop()
        }
      },
      { scope: 'file' },
    ],
    db: async ({ database }, use) => {
      try {
        await use(database.db)
      } finally {
        await database.handle.truncate()
      }
    },
    tx: async ({ database }, use) => {
      await withRollback(database.db, (tx) => use(tx))
    },
  })
}
