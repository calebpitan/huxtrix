import { type Database, sql } from '@hux/datasource'
import { getLogger } from '@hux/logger'
import { type CapturedLogs, captureLogs } from '@hux/testing/logs'

import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, vi } from 'vitest'

import { test } from '../test/database'
import { type InitAuthOptions, initAuth } from './auth'

// Whatever fails while someone signs in, no line holds what identifies them: an email, a name, a
// session token, a verification token or its hash. Each test sends a marker through a real failed
// statement, the way a sign-in does, and reads every log call and console write.

const MARKER = `marker87${Math.random().toString(36).slice(2, 10)}`
const EMAIL = `${MARKER}@example.test`
const ORIGIN = 'http://127.0.0.1:3999'
const BASE = `${ORIGIN}/api/auth`

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', 'a-test-secret-a-test-secret-a-test-secret')
  vi.stubEnv('AUTH_TRUST_HOST', 'true')
  vi.stubEnv('AUTH_RESEND_KEY', 're_test')
  // The email provider sends with fetch; the stub keeps every test off the network.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 })),
  )
  return () => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  }
})

function authOptions(overrides: Partial<InitAuthOptions> = {}): InitAuthOptions {
  return {
    debug: false,
    email: { serverAddress: 'auth@example.test' },
    sessionStrategy: 'jwt',
    getIntent: async () => 'signup',
    getBaseUrl: async () => ORIGIN,
    ...overrides,
  }
}

/** Asks for the CSRF token, then posts the email sign-in form with it. */
async function signInWithEmail(handlers: ReturnType<typeof initAuth>['handlers']) {
  const csrf = await handlers.GET(new NextRequest(`${BASE}/csrf`))
  const { csrfToken } = (await csrf.json()) as { csrfToken: string }
  const cookie = csrf.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')

  return handlers.POST(
    new NextRequest(`${BASE}/signin/resend`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
      body: new URLSearchParams({ csrfToken, email: EMAIL, callbackUrl: ORIGIN }).toString(),
    }),
  )
}

interface ErrorLine {
  message: string
  authError: { type: string; kind?: string }
  failure: { type: string; code?: string }[]
}

function errorLines(logs: CapturedLogs): ErrorLine[] {
  return logs.levels.error.mock.calls.map((call) => {
    const [message, , fields] = call as [string, unknown, Omit<ErrorLine, 'message'>]
    return { message, ...fields }
  })
}

/** Nothing the visitor sent, and nothing written by Auth.js's own logger. */
function expectNoMarker(logs: CapturedLogs) {
  expect(logs.text()).not.toContain(MARKER)
  expect(logs.console.error).not.toHaveBeenCalled()
  expect(logs.console.warn).not.toHaveBeenCalled()
  expect(logs.console.log).not.toHaveBeenCalled()
}

describe('a failed adapter query', () => {
  test('under database sessions, writes no session token', async ({ tx }) => {
    // The session token is the cookie: the statement's only parameter.
    await tx.execute(sql`ALTER TABLE sessions RENAME TO sessions_gone`)
    const { handlers } = initAuth(
      tx as unknown as Database,
      authOptions({ sessionStrategy: 'database' }),
    )
    const logs = captureLogs(getLogger())

    const response = await handlers.GET(
      new NextRequest(`${BASE}/session`, {
        headers: { cookie: `authjs.session-token=${MARKER}` },
      }),
    )

    expect(response.status).toBe(200)
    expectNoMarker(logs)
    const lines = errorLines(logs)
    expect(lines.map((line) => line.authError.type)).toEqual(['AdapterError', 'SessionTokenError'])
    for (const line of lines) {
      expect(line.message).toBe('sign-in failed')
      expect(line.failure.map((link) => link.type)).toContain('DrizzleQueryError')
      expect(line.failure.at(-1)).toMatchObject({ type: 'PostgresError', code: '42P01' })
    }
  })

  test('under the app’s JWT sessions, writes no email, message, detail or hint', async ({ tx }) => {
    // The insert of the verification token is refused with the email in the message, the detail
    // and the hint, the way a constraint or a trigger can quote a row.
    await tx.execute(sql`
      CREATE FUNCTION refuse_token_87() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'refused %', NEW.identifier
          USING DETAIL = 'identifier ' || NEW.identifier, HINT = NEW.identifier;
      END $$
    `)
    await tx.execute(sql`
      CREATE TRIGGER refuse_token_87 BEFORE INSERT ON verification_tokens
      FOR EACH ROW EXECUTE FUNCTION refuse_token_87()
    `)
    const { handlers } = initAuth(tx as unknown as Database, authOptions())
    const logs = captureLogs(getLogger())

    const response = await signInWithEmail(handlers)

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).not.toContain(MARKER)
    expectNoMarker(logs)
    const [line] = errorLines(logs)
    expect(line?.authError).toEqual({ type: 'AdapterError', kind: 'error' })
    expect(line?.failure.map((link) => link.type)).toEqual([
      'AdapterError',
      'Object',
      'DrizzleQueryError',
      'PostgresError',
    ])
    expect(line?.failure.at(-1)).toMatchObject({ code: 'P0001' })
  })
})

describe('the signIn callback’s own query', () => {
  test('failing writes no email, and is a server fault', async ({ tx }) => {
    // The adapter has already read the user when the callback runs its own statement; the table
    // goes away just before that statement, so the callback's query is the one that fails.
    const session = new Proxy(tx, {
      get(target, key, receiver) {
        if (key !== 'execute') return Reflect.get(target, key, receiver) as unknown
        return async (query: Parameters<typeof tx.execute>[0]) => {
          await target.execute(sql`ALTER TABLE users RENAME TO users_gone`)
          return target.execute(query)
        }
      },
    })
    const { handlers } = initAuth(
      session as unknown as Database,
      authOptions({ getIntent: async () => 'signin' }),
    )
    const logs = captureLogs(getLogger())

    await signInWithEmail(handlers)

    expectNoMarker(logs)
    expect(logs.levels.warn).not.toHaveBeenCalled()
    const [line] = errorLines(logs)
    expect(line?.authError).toEqual({ type: 'AccessDenied', kind: 'error' })
    expect(line?.failure.map((link) => link.type)).toEqual([
      'AccessDenied',
      'Object',
      'DrizzleQueryError',
      'PostgresError',
    ])
    expect(line?.failure.at(-1)).toMatchObject({ code: '42P01' })
  })

  test('throwing an error of its own writes none of its message', async ({ tx }) => {
    const { handlers } = initAuth(
      tx as unknown as Database,
      authOptions({
        getIntent: async () => {
          throw new TypeError(`no intent for ${EMAIL}`)
        },
      }),
    )
    const logs = captureLogs(getLogger())

    await signInWithEmail(handlers)

    expectNoMarker(logs)
    const [line] = errorLines(logs)
    expect(line?.authError.type).toBe('AccessDenied')
    expect(line?.failure.map((link) => link.type)).toEqual(['AccessDenied', 'Object', 'TypeError'])
  })
})

describe('debug', () => {
  test('names each step and none of its data', async ({ tx }) => {
    await tx.execute(sql`ALTER TABLE verification_tokens RENAME TO verification_tokens_gone`)
    const { handlers } = initAuth(tx as unknown as Database, authOptions({ debug: true }))
    const logs = captureLogs(getLogger())

    await signInWithEmail(handlers)

    expectNoMarker(logs)
    const steps = logs.levels.debug.mock.calls.map((call) => {
      const [message, fields] = call as [string, { step: string }]
      expect(message).toBe('sign-in step')
      expect(Object.keys(fields)).toEqual(['step'])
      return fields.step
    })
    expect(steps).toContain('adapter_getUserByEmail')
    expect(steps).toContain('adapter_createVerificationToken')
    // Auth.js warns `debug-enabled` once per process, so the warning is tested on the logger
    // itself, in `internal/logger.test.ts`.
  })

  test('off, writes no debug line, whatever the log level', async ({ tx }) => {
    await tx.execute(sql`ALTER TABLE verification_tokens RENAME TO verification_tokens_gone`)
    const { handlers } = initAuth(tx as unknown as Database, authOptions({ debug: false }))
    const logs = captureLogs(getLogger())

    await signInWithEmail(handlers)

    expectNoMarker(logs)
    expect(logs.levels.debug).not.toHaveBeenCalled()
    expect(logs.levels.error).toHaveBeenCalled()
  })
})
