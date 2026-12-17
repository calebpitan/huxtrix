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

/** A fixture asked for by a test that has already timed out (or was cancelled). */
class TestAlreadyOverError extends Error {
  constructor() {
    super('The test ended before its database fixture was ready, so its body does not run.')
  }
}

/**
 * Resolves when `work` settles or `signal` aborts, whichever comes first. Vitest aborts a test's
 * signal when the test times out, and runs the fixture teardowns only afterwards, or never when
 * the fixture was set up after the teardowns ran: this is how a fixture ends its work at the
 * timeout anyway.
 */
function untilSettledOrAborted(work: Promise<unknown>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const done = () => {
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
    work.then(done, done)
  })
}

/**
 * A teardown that failed after its test was aborted. Nothing may await it any more, because
 * Vitest can have run its teardowns already, so it is reported here rather than thrown into a
 * promise nobody holds.
 */
function reportLateTeardownError(fixture: string, error: unknown) {
  console.warn(`[@hux/testing] the ${fixture} teardown of a timed-out test failed:`, error)
}

/**
 * Builds a Vitest `test` with three fixtures. Fixtures are lazy: a test gets only the ones it names.
 *
 * - `database` (once per file): a copy of the migrated template, opened with `open`, and dropped
 *   after the file.
 * - `tx` (rollback mode): a transaction on that database, rolled back after the test.
 * - `db` (commit mode): the root handle. Writes commit. Every table is truncated after the test.
 *
 * A test that times out before `tx` or `db` is ready never gets it, and its body never runs: the
 * file's first test pays for creating the database, and can time out there. `tx` rolls back when
 * its test times out, and `db` truncates then, without waiting for Vitest's teardown. These
 * assume a test is not retried: a retry replaces the test's signal.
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
          // Dropped first: `FORCE` ends every session on the database, so closing the client
          // cannot wait for a statement still queued on one of them.
          await handle.drop()
          await options.close(db)
        }
      },
      { scope: 'file' },
    ],
    db: async ({ database, signal }, use) => {
      if (signal.aborted) throw new TestAlreadyOverError()
      // Never rejects, so the truncate always runs.
      await untilSettledOrAborted(use(database.db), signal)
      try {
        await database.handle.truncate()
      } catch (error) {
        if (!signal.aborted) throw error
        // A timed-out body can still be writing, and the truncate can deadlock with it (the
        // server ends one of the two). Once more, then report.
        try {
          await database.handle.truncate()
        } catch (again) {
          reportLateTeardownError('db', again)
        }
      }
    },
    tx: async ({ database, signal }, use) => {
      if (signal.aborted) throw new TestAlreadyOverError()
      let used = false
      try {
        await withRollback(database.db, async (tx) => {
          // Opening the transaction can outlast the test: then it is rolled back unused.
          if (signal.aborted) return
          used = true
          await untilSettledOrAborted(use(tx), signal)
        })
      } catch (error) {
        if (!used || !signal.aborted) throw error
        reportLateTeardownError('tx', error)
      }
    },
  })
}
