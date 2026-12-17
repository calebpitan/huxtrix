import { expect } from 'vitest'

interface PostgresFailure {
  code?: string
  constraint_name?: string
}

/** The Postgres error under drizzle's `DrizzleQueryError`, or the error itself. */
function postgresFailure(error: unknown): PostgresFailure {
  if (typeof error !== 'object' || error === null) return {}
  const cause = 'cause' in error ? error.cause : undefined
  const source = typeof cause === 'object' && cause !== null ? cause : error
  return {
    code: 'code' in source && typeof source.code === 'string' ? source.code : undefined,
    constraint_name:
      'constraint_name' in source && typeof source.constraint_name === 'string'
        ? source.constraint_name
        : undefined,
  }
}

/** Postgres error codes the tests expect. */
export const UNIQUE_VIOLATION = '23505'
export const CHECK_VIOLATION = '23514'
export const FOREIGN_KEY_VIOLATION = '23503'

/** Awaits `run` and returns the Postgres error code it was refused with. */
export async function refusalCode(run: Promise<unknown>): Promise<string | undefined> {
  const error = await run.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error, 'the statement was expected to fail').toBeDefined()
  return postgresFailure(error).code
}

/** Awaits `run` and asserts that Postgres refused it with `code` on `constraint`. */
export async function expectRefused(run: Promise<unknown>, code: string, constraint: string) {
  const error = await run.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error, 'the statement was expected to fail').toBeDefined()
  expect(postgresFailure(error)).toEqual({ code, constraint_name: constraint })
}
