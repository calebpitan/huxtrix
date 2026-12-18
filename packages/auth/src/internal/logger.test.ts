import { getLogger } from '@hux/logger'
import { captureLogs } from '@hux/testing/logs'

import { AuthError, CredentialsSignin } from 'next-auth'
import { describe, expect, test } from 'vitest'

import { createAuthLogger } from './logger'

// The logger handed to Auth.js, called the way Auth.js calls it. `auth.test.ts` sends real failed
// sign-ins through it; these are the cases a flow cannot reach on demand.

const MARKER = `marker87${Math.random().toString(36).slice(2, 10)}`

describe('createAuthLogger', () => {
  test('sets every level, so Auth.js never falls back to its own logger', () => {
    const logger = createAuthLogger({ debug: false })
    expect(typeof logger.error).toBe('function')
    expect(typeof logger.warn).toBe('function')
    expect(typeof logger.debug).toBe('function')
  })
})

describe('error', () => {
  test('names an error that is not an AuthError by its class, with frames and no message', () => {
    const logs = captureLogs(getLogger())

    createAuthLogger({ debug: false }).error(new TypeError(`no user ${MARKER}@example.test`))

    expect(logs.text()).not.toContain(MARKER)
    const [message, error, fields] = logs.levels.error.mock.calls[0] ?? []
    expect(message).toBe('sign-in failed')
    expect(error).toBeUndefined()
    expect(fields).toMatchObject({
      authError: { type: 'TypeError' },
      failure: [{ type: 'TypeError', frames: expect.any(Array) as unknown }],
    })
    expect(fields).not.toHaveProperty('authError.kind')
  })

  test('is a warning, with no frames, for a visitor’s mistake with nothing under it', () => {
    const logs = captureLogs(getLogger())

    createAuthLogger({ debug: false }).error(new CredentialsSignin())

    expect(logs.levels.error).not.toHaveBeenCalled()
    expect(logs.levels.warn.mock.calls).toEqual([
      [
        'sign-in failed',
        {
          authError: { type: 'CredentialsSignin', kind: 'signIn' },
          failure: [{ type: 'CredentialsSignin' }],
        },
      ],
    ])
  })

  test('keeps a type or kind only when it is a short token', () => {
    class OddError extends AuthError {
      static override type = `odd ${MARKER}@example.test`
      static kind = `kind ${MARKER}`
    }
    const logs = captureLogs(getLogger())

    createAuthLogger({ debug: false }).error(new OddError())

    expect(logs.text()).not.toContain(MARKER)
    expect(logs.levels.error.mock.calls[0]?.[2]).toMatchObject({
      authError: { type: 'AuthError', kind: 'error' },
    })
  })
})

describe('warn', () => {
  test('gives a code Auth.js warns with, and nothing else', () => {
    const logs = captureLogs(getLogger())
    const logger = createAuthLogger({ debug: true })

    // Auth.js calls `warnings.forEach(logger.warn)`, so an index and the list come along.
    logger.warn('debug-enabled')
    Reflect.apply(logger.warn, undefined, [`${MARKER}-code`, 0, [MARKER]])

    expect(logs.text()).not.toContain(MARKER)
    expect(logs.levels.warn.mock.calls).toEqual([
      ['sign-in library warning', { code: 'debug-enabled' }],
      ['sign-in library warning', { code: 'unknown' }],
    ])
    expect(logs.console.warn).not.toHaveBeenCalled()
  })
})

describe('debug', () => {
  test('names the step and never reads its data', () => {
    const logs = captureLogs(getLogger())
    const logger = createAuthLogger({ debug: true })

    logger.debug('adapter_getUserByEmail', { args: [`${MARKER}@example.test`] })
    logger.debug('request', { body: { email: `${MARKER}@example.test` } })
    logger.debug(`step for ${MARKER}@example.test`)

    expect(logs.text()).not.toContain(MARKER)
    expect(logs.levels.debug.mock.calls).toEqual([
      ['sign-in step', { step: 'adapter_getUserByEmail' }],
      ['sign-in step', { step: 'request' }],
      ['sign-in step', { step: 'other' }],
    ])
  })

  test('writes nothing when debug is off', () => {
    const logs = captureLogs(getLogger())

    createAuthLogger({ debug: false }).debug('adapter_getUserByEmail', { args: [MARKER] })

    expect(logs.count()).toBe(0)
  })
})
