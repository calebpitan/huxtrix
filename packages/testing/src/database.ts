import { randomUUID } from 'node:crypto'

import postgres from 'postgres'
import { inject } from 'vitest'

import { type HuxPostgres, TEST_DATABASE_PREFIX, postgresUrl } from './provided'
import { restoreSeedRows, seededTables } from './seed'

export interface TestDatabase {
  /** `hux_test_<random>` */
  readonly name: string
  /** The connection string for this database on the run's container */
  readonly url: string
  /**
   * Empties every table except the migrations journal, then puts back the rows the migrations
   * seeded, in one transaction. Afterwards the database holds what the migrations seeded, and
   * nothing else.
   */
  truncate(): Promise<void>
  /** Drops the database, ending any session left on it, then closes this helper's connection */
  drop(): Promise<void>
}

const quiet = { max: 1, onnotice: () => undefined } as const

/** How long closing the truncate connection may wait for a statement before it is cut, in seconds */
const CLEANER_CLOSE_TIMEOUT_S = 5

function containerTarget(): HuxPostgres {
  // inject() returns undefined when the project has no database globalSetup.
  const target: HuxPostgres | undefined = inject('huxPostgres')
  if (!target) {
    throw new Error(
      'No test database: this Vitest project does not start the Postgres container. ' +
        'Use defineHuxProject({ database: true }) in its vitest config.',
    )
  }
  return target
}

/**
 * Refuses any URL that is not a `hux_test_` database on the container this run started. The URL
 * never comes from `DATABASE_URL`; this guard keeps it that way if the code here changes.
 */
export function assertTestDatabaseUrl(url: string, target: HuxPostgres = containerTarget()) {
  const parsed = new URL(url)
  const database = parsed.pathname.slice(1)
  const sameServer = parsed.hostname === target.host && Number(parsed.port) === target.port

  if (!sameServer || !database.startsWith(TEST_DATABASE_PREFIX)) {
    throw new Error(
      `Refusing to use ${parsed.hostname}:${parsed.port}/${database}: tests only use ` +
        `${TEST_DATABASE_PREFIX}* databases on the container this run started.`,
    )
  }
}

/** Lists the tables in `public`, except the migrations journal, quoted for SQL. */
async function userTables(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name
      FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> '__drizzle_migrations'
  `
  return rows.map((row) => row.name)
}

/**
 * Copies the migrated template into a new database of its own. About 40 ms.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const target = containerTarget()
  const name = `${TEST_DATABASE_PREFIX}${randomUUID().replaceAll('-', '')}`
  const url = postgresUrl(target, name)
  assertTestDatabaseUrl(url, target)

  const admin = postgres(postgresUrl(target, target.adminDatabase), quiet)
  try {
    await admin.unsafe(`CREATE DATABASE "${name}" TEMPLATE "${target.template}"`)
  } finally {
    await admin.end()
  }

  let cleaner: postgres.Sql | undefined

  return {
    name,
    url,
    async truncate() {
      cleaner ??= postgres(url, quiet)
      const tables = await userTables(cleaner)
      if (tables.length === 0) return
      const seeded = await seededTables(cleaner)
      await cleaner.begin(async (tx) => {
        await tx.unsafe(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`)
        await restoreSeedRows(tx, seeded)
      })
    },
    async drop() {
      // Dropped before the cleaner is closed: `FORCE` ends every session on the database, the
      // cleaner's included, so a truncate stuck behind a lock cannot hold the file's teardown.
      const dropper = postgres(postgresUrl(target, target.adminDatabase), quiet)
      try {
        await dropper.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      } finally {
        await dropper.end()
        await cleaner?.end({ timeout: CLEANER_CLOSE_TIMEOUT_S })
      }
    },
  }
}

/** A drizzle database or transaction: anything that can open a transaction. */
export interface Transactional<Tx> {
  transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T>
}

/** The transaction handle a drizzle database passes to `transaction()`. */
export type TransactionOf<DB> = DB extends Transactional<infer Tx> ? Tx : never

class RollbackSignal extends Error {}

/**
 * Runs `run` inside a transaction and rolls it back, whatever `run` wrote. Returns what `run`
 * returned. Code that opens its own transaction on the root handle does not run inside this one, so
 * it cannot be tested this way; use the commit-mode `db` fixture.
 */
export async function withRollback<Tx, R>(
  db: Transactional<Tx>,
  run: (tx: Tx) => Promise<R>,
): Promise<R> {
  let result: { value: R } | undefined

  try {
    await db.transaction(async (tx) => {
      result = { value: await run(tx) }
      throw new RollbackSignal()
    })
  } catch (error) {
    if (!(error instanceof RollbackSignal)) throw error
  }

  if (!result) throw new Error('withRollback: the transaction ended without running')
  return result.value
}
