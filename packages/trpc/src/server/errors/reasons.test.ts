import { insertUser } from '@hux/datasource/testing'
import { TRPCError, type inferRouterError } from '@trpc/server'

import { describe, expect, expectTypeOf } from 'vitest'

import * as errors from './index'
import { test } from '../../../test/database'
import { fetchTRPC, readTRPCResponse, testSession, trpcBatchRequest } from '../../testing'
import type { AppRouter } from '../routers/app'
import { ERROR_REASONS, type ErrorReason, errorReasonOf, isErrorReason } from './reasons'

const UNKNOWN_ID = '01JZZZZZZZZZZZZZZZZZZZZZZZ'

/** Every error class the errors barrel exports, by export name. */
function exportedErrorClasses(): [string, new (args: never) => object][] {
  return Object.entries(errors).flatMap(([name, value]) =>
    typeof value === 'function' && value.prototype instanceof Error
      ? [[name, value as unknown as new (args: never) => object]]
      : [],
  )
}

describe('the reasons', () => {
  test('every exported error class has a known reason, and no two share one', () => {
    const classes = exportedErrorClasses()
    expect(classes.length).toBeGreaterThan(0)

    // The constructors only store their argument; a placeholder is enough to read `reason`.
    const placeholder = { info: { label: 'id', value: 'x' } } as never
    const reasons = classes.map(([name, ErrorClass]) => {
      const reason: unknown = Reflect.get(new ErrorClass(placeholder), 'reason')
      expect.soft(isErrorReason(reason), `${name}.reason`).toBe(true)
      return reason
    })

    expect(new Set(reasons).size).toBe(reasons.length)
    expect([...reasons].sort()).toEqual([...ERROR_REASONS].sort())
  })

  test('are kebab-case', () => {
    for (const reason of ERROR_REASONS) expect(reason).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
  })

  test('are read from a tagged cause only', () => {
    const tagged = new errors.UserNotFoundError({ info: { label: 'id', value: 'x' } })
    expect(errorReasonOf(new TRPCError({ code: 'NOT_FOUND', cause: tagged }))).toBe(
      'user-not-found',
    )
    expect(errorReasonOf(new TRPCError({ code: 'NOT_FOUND', cause: new Error('plain') }))).toBe(
      null,
    )
    expect(errorReasonOf(new TRPCError({ code: 'INTERNAL_SERVER_ERROR' }))).toBe(null)
  })

  test('are never taken from a foreign error that has its own reason', () => {
    // Node's system and TLS errors carry a `reason` of their own; it must not reach the browser.
    const tls = Object.assign(new Error('socket hang up'), { reason: 'certificate has expired' })
    const odd = Object.assign(new Error('odd'), { reason: 404 })

    expect(errorReasonOf(new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause: tls }))).toBe(null)
    expect(errorReasonOf(new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause: odd }))).toBe(null)
    expect(errorReasonOf(null)).toBe(null)
  })

  test('are typed for the client', () => {
    type ClientErrorData = inferRouterError<AppRouter>['data']
    expectTypeOf<ClientErrorData['reason']>().toEqualTypeOf<ErrorReason | null>()
  })
})

describe('a failed call over HTTP', () => {
  test('carries the reason of its tagged error', async ({ db }) => {
    const read = await readTRPCResponse(
      await fetchTRPC(
        trpcBatchRequest([{ path: 'user.getByID', input: { id: UNKNOWN_ID } }], {
          method: 'GET',
        }),
        { db, session: null },
      ),
    )

    expect(read.status).toBe(404)
    expect(read.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({ code: 'NOT_FOUND', reason: 'user-not-found' }) as unknown,
      },
    ])
  })

  test('in a batch, each call carries its own reason, and untagged failures carry null', async ({
    db,
  }) => {
    const ada = await insertUser(db, { username: 'ada' })

    const read = await readTRPCResponse(
      await fetchTRPC(
        trpcBatchRequest(
          [
            { path: 'user.getByID', input: { id: UNKNOWN_ID } },
            { path: 'user.getByID', input: { id: 'not-an-id' } },
            { path: 'user.getByUsername', input: { username: 'ada' } },
          ],
          { method: 'GET' },
        ),
        { db, session: null },
      ),
    )

    expect(read.status).toBe(207)
    expect(read.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({ code: 'NOT_FOUND', reason: 'user-not-found' }) as unknown,
      },
      {
        ok: false,
        error: expect.objectContaining({ code: 'BAD_REQUEST', reason: null }) as unknown,
      },
      { ok: true, data: expect.objectContaining({ id: ada.id }) as unknown },
    ])
  })

  test('a mutation batch: a conflict carries its reason, a refused session carries null', async ({
    db,
  }) => {
    await insertUser(db, { username: 'ada' })
    const grace = await insertUser(db, { username: 'grace' })
    const input = { id: grace.id, data: { username: 'ada' } }

    const signedIn = await readTRPCResponse(
      await fetchTRPC(trpcBatchRequest([{ path: 'user.updateUsername', input }]), {
        db,
        session: testSession(grace),
      }),
    )
    const signedOut = await readTRPCResponse(
      await fetchTRPC(trpcBatchRequest([{ path: 'user.updateUsername', input }]), {
        db,
        session: null,
      }),
    )

    expect(signedIn.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({ code: 'CONFLICT', reason: 'user-exists' }) as unknown,
      },
    ])
    expect(signedOut.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({ code: 'UNAUTHORIZED', reason: null }) as unknown,
      },
    ])
  })
})
