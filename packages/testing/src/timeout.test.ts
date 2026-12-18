// What a test that times out leaves behind (#88). The order of the tests matters: each check reads
// what the test before it did, so this file runs in order and its first test must stay first.
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { afterEach, describe, expect } from 'vitest'

import { createDatabaseTest } from './fixtures'
import { POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS, POSTGRES_LOCK_TIMEOUT_MS } from './provided'

const test = createDatabaseTest({
  open: (url) => drizzle(url),
  close: (db) => db.$client.end(),
})

type Executor = Pick<ReturnType<typeof drizzle>, 'execute'>

// A check waits for the file's database like any test, so it gets room for a busy machine. The
// tests that are meant to time out have timeouts far below the time any of this takes.
const CHECK_TIMEOUT = 30_000

/** Which timed-out bodies ran. A body that runs after its test timed out is the defect. */
const ran = { g1: false, g3: false, g5: false }

// `test.fails` clears the errors of a test that failed as expected, after the test's hooks have
// run, so the error each test ended with is read here.
const errors = new Map<string, string | undefined>()
afterEach(({ task }) => {
  errors.set(task.name, task.result?.errors?.[0]?.name)
})

/**
 * Sessions of this database, other than the one `db` runs on, that sit idle inside a transaction.
 * Ask through a test's own `tx`, which is itself idle in its transaction between statements.
 */
async function idleInTransaction(db: Executor) {
  const [row] = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database()
       AND pid <> pg_backend_pid()
       AND state LIKE 'idle in transaction%'`)
  return row?.n
}

async function countUsers(db: Executor) {
  const [row] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM users`)
  return row?.n
}

/** Lets every callback already queued run, a late fixture's included. */
async function settle(db: Executor) {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))
  await db.execute(sql`SELECT 1`)
}

const G1 = 'g1: times out while the file database is created'

test.fails(G1, { timeout: 1 }, async ({ tx }) => {
  ran.g1 = true
  await tx.execute(sql`LOCK TABLE users IN ACCESS EXCLUSIVE MODE`)
})

test(
  'g1: the next test gets the table, the late body never ran, and no transaction is left open',
  { timeout: CHECK_TIMEOUT },
  async ({ tx, database }) => {
    expect(errors.get(G1)).toBe('TestTimeoutError')
    await settle(database.db)

    await tx.execute(sql`LOCK TABLE users IN ACCESS EXCLUSIVE MODE`)
    expect(ran.g1).toBe(false)
    expect(await idleInTransaction(tx)).toBe(0)
  },
)

const G3 = 'g3: times out in the middle of its body, holding a lock'
let lockedOut: Executor | undefined
let freedBeforeTeardown = false

/** Whether a session of this database holds an exclusive lock on `users`. Never waits for it. */
async function usersLocked(db: Executor) {
  const [row] = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM pg_locks
     WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
       AND relation = 'users'::regclass
       AND mode = 'AccessExclusiveLock'
       AND granted`)
  return (row?.n ?? 0) > 0
}

describe('g3', () => {
  // So that g3 times out in its body even when it runs alone (`-t g3`), not while the file's
  // database is created.
  test('g3: the file database is ready', { timeout: CHECK_TIMEOUT }, async ({ tx }) => {
    await tx.execute(sql`SELECT 1`)
  })

  // Runs before Vitest's own fixture teardown, so it tells a transaction that ended at the timeout
  // from one that ends only at the teardown. It waits for the lock to go, by count of checks.
  afterEach(async () => {
    if (!lockedOut) return
    for (let check = 0; check < 300 && !freedBeforeTeardown; check++) {
      freedBeforeTeardown = !(await usersLocked(lockedOut))
      if (!freedBeforeTeardown) await new Promise((resolve) => setTimeout(resolve, 10))
    }
    lockedOut = undefined
  })

  test.fails(G3, { timeout: 200 }, async ({ tx, database }) => {
    ran.g3 = true
    lockedOut = database.db
    await tx.execute(
      sql`INSERT INTO users (id, email) VALUES ('01JZ00000000000000000000G3', 'g3@example.test')`,
    )
    await tx.execute(sql`LOCK TABLE users IN ACCESS EXCLUSIVE MODE`)
    // Never ends: the test times out here.
    await new Promise(() => undefined)
  })
})

test(
  'g3: the timed-out transaction was rolled back, and the next test starts clean',
  { timeout: CHECK_TIMEOUT },
  async ({ tx }) => {
    expect(ran.g3).toBe(true)
    expect(errors.get(G3)).toBe('TestTimeoutError')
    expect(freedBeforeTeardown).toBe(true)

    expect(await countUsers(tx)).toBe(0)
    expect(await idleInTransaction(tx)).toBe(0)
  },
)

test('g4: the server limits every lock wait and every idle transaction', async ({ tx }) => {
  const rows = await tx.execute<{ name: string; setting: string; unit: string }>(sql`
    SELECT name, setting, unit FROM pg_settings
     WHERE name IN ('lock_timeout', 'idle_in_transaction_session_timeout')
     ORDER BY name`)
  expect(rows).toEqual([
    {
      name: 'idle_in_transaction_session_timeout',
      setting: String(POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS),
      unit: 'ms',
    },
    { name: 'lock_timeout', setting: String(POSTGRES_LOCK_TIMEOUT_MS), unit: 'ms' },
  ])
})

// g5: the test times out while its transaction is being opened. `transaction()` waits before it
// starts, which stands in for a `begin` that takes long on a busy machine.
const SLOW_BEGIN_MS = 300
let slowBegin = false
let lateTransaction: Promise<unknown> | undefined

const slowTest = createDatabaseTest({
  open: (url) => {
    const db = drizzle(url)
    const begin = db.transaction.bind(db)
    db.transaction = ((...args: Parameters<typeof begin>) => {
      if (!slowBegin) return begin(...args)
      const started = new Promise((resolve) => setTimeout(resolve, SLOW_BEGIN_MS)).then(() =>
        begin(...args),
      )
      lateTransaction = started.catch(() => undefined)
      return started
    }) as typeof db.transaction
    return db
  },
  close: (db) => db.$client.end(),
})

slowTest('g5: warms its database', { timeout: CHECK_TIMEOUT }, async ({ tx }) => {
  await tx.execute(sql`SELECT 1`)
  slowBegin = true
})

const G5 = 'g5: times out while its transaction is being opened'

slowTest.fails(G5, { timeout: 50 }, async ({ tx }) => {
  ran.g5 = true
  await tx.execute(sql`LOCK TABLE users IN ACCESS EXCLUSIVE MODE`)
})

slowTest(
  'g5: the late transaction ends without running the body, and none is left open',
  { timeout: CHECK_TIMEOUT },
  async ({ database }) => {
    slowBegin = false
    expect(errors.get(G5)).toBe('TestTimeoutError')
    await lateTransaction
    await settle(database.db)

    expect(ran.g5).toBe(false)
    expect(await idleInTransaction(database.db)).toBe(0)
    expect(await countUsers(database.db)).toBe(0)
  },
)
