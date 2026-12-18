import { sql } from '@hux/datasource'
import { getLogger } from '@hux/logger'
import { captureLogs } from '@hux/testing/logs'

import { describe, expect, vi } from 'vitest'

import { emailSignInAction } from '@/lib/actions/auth'
import { signIn } from '@/lib/auth/server'

import { test } from '../../../test/database'

vi.mock('@/lib/auth/server', () => ({ signIn: vi.fn() }))

// The email sign-in action answers every failure with a fixed message and logs it by class and
// code: the error's message, and the database error under an Auth.js error, hold the email.

const MARKER = `marker87${Math.random().toString(36).slice(2, 10)}`
const EMAIL = `${MARKER}@example.test`

/**
 * Shaped as Auth.js builds an `AdapterError` around a failed query: the query error under `err`,
 * and the fields of the database error spread beside it. `next-auth` itself is not imported: it
 * imports `next/server`, which this project's resolver does not find.
 */
class AdapterError extends Error {
  readonly type = 'AdapterError'

  constructor(err: Error) {
    const spread: object = typeof err.cause === 'object' && err.cause !== null ? err.cause : {}
    super(undefined, { cause: { err, ...spread } })
    this.name = 'AdapterError'
  }
}

const initialState = { errors: { email: undefined } }

function form() {
  const data = new FormData()
  data.set('email', EMAIL)
  data.set('redirectTo', '/')
  return data
}

/** The action runs in a log context, a child logger: the child is the logger the test spies on. */
function captureActionLogs() {
  const log = getLogger()
  vi.spyOn(log, 'child').mockReturnValue(log)
  return captureLogs(log)
}

describe('emailSignInAction', () => {
  test('refuses a value that is not an email without logging or answering it', async () => {
    // What a visitor types into the email field by mistake, a password among it, is refused here.
    vi.mocked(signIn).mockClear()
    const data = new FormData()
    data.set('email', `${MARKER} is not an email`)
    data.set('redirectTo', `/${MARKER}`)
    const logs = captureActionLogs()

    const state = await emailSignInAction(initialState, data)

    expect(signIn).not.toHaveBeenCalled()
    expect(state.success).toBe(false)
    expect(state.errors.email?.length).toBeGreaterThan(0)
    expect(JSON.stringify(state)).not.toContain(MARKER)
    expect(logs.text()).not.toContain(MARKER)
    expect(logs.levels.warn.mock.calls.map(([message]) => message)).toEqual([
      'email sign in validation failed',
    ])
  })

  test('answers and logs an error of its own without its message', async () => {
    vi.mocked(signIn).mockRejectedValueOnce(new TypeError(`cannot sign in ${EMAIL}`))
    const logs = captureActionLogs()

    const state = await emailSignInAction(initialState, form())

    expect(state).toEqual({ ...initialState, success: false, message: 'Sign in failed' })
    expect(logs.text()).not.toContain(MARKER)
    expect(logs.levels.error.mock.calls).toEqual([
      [
        'email sign in failed',
        undefined,
        { failure: [expect.objectContaining({ type: 'TypeError' })] },
      ],
    ])
  })

  test('answers and logs an Auth.js error around a failed query without the email', async ({
    tx,
  }) => {
    const failedQuery: unknown = await tx.execute(sql`SELECT ${EMAIL}::int`).then(
      () => undefined,
      (error: unknown) => error,
    )
    expect(failedQuery).toBeInstanceOf(Error)
    vi.mocked(signIn).mockRejectedValueOnce(new AdapterError(failedQuery as Error))
    const logs = captureActionLogs()

    const state = await emailSignInAction(initialState, form())

    expect(JSON.stringify(state)).not.toContain(MARKER)
    expect(state.message).toBe('Sign in failed')
    expect(logs.text()).not.toContain(MARKER)
    const fields = logs.levels.error.mock.calls[0]?.[2] as { failure: { type: string }[] }
    expect(fields.failure.map((link) => link.type)).toEqual([
      'AdapterError',
      'Object',
      'DrizzleQueryError',
      'PostgresError',
    ])
  })

  test('throws a redirect on', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/;307;',
    })
    vi.mocked(signIn).mockRejectedValueOnce(redirect)
    const logs = captureActionLogs()

    await expect(emailSignInAction(initialState, form())).rejects.toBe(redirect)
    expect(logs.levels.error).not.toHaveBeenCalled()
  })
})
