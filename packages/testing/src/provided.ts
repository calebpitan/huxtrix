/**
 * Where the run's Postgres container listens. `globalSetup` provides it, and the test workers read
 * it with `inject('huxPostgres')`.
 */
export interface HuxPostgres {
  host: string
  port: number
  user: string
  password: string
  /** The database that only creates and drops the others */
  adminDatabase: string
  /** The database the migrations were applied to. Each test file gets a copy of it. */
  template: string
}

declare module 'vitest' {
  export interface ProvidedContext {
    huxPostgres: HuxPostgres
  }
}

/** Every database a test file uses starts with this. The guard refuses any other name. */
export const TEST_DATABASE_PREFIX = 'hux_test_'

export function postgresUrl(target: HuxPostgres, database: string): string {
  const url = new URL('postgres://localhost')
  url.hostname = target.host
  url.port = String(target.port)
  url.username = encodeURIComponent(target.user)
  url.password = encodeURIComponent(target.password)
  url.pathname = `/${database}`
  return url.toString()
}

/**
 * The longest any statement of a test run waits for a lock, in milliseconds (`lock_timeout`). A
 * backstop: the fixtures end a timed-out test's transaction themselves. The tests that wait for a
 * lock on purpose (the race tests) wait well under a second, inside a 15 s test timeout.
 */
export const POSTGRES_LOCK_TIMEOUT_MS = 60_000

/**
 * The longest a session may sit idle inside a transaction before the server ends it, in
 * milliseconds (`idle_in_transaction_session_timeout`). A backstop, like the lock timeout: the
 * longest a test keeps a transaction idle on purpose is its own timeout, 15 s at most.
 */
export const POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS = 60_000
