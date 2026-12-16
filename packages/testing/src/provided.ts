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
