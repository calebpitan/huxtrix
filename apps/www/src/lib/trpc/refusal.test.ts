import { TRPCError } from '@trpc/server'

import { forbidden, notFound, unauthorized } from 'next/navigation'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { ServerCallError, classifyRefusal, routeRefusal } from './refusal'

// The real functions refuse to run outside a render. Like them, the stand-ins throw.
vi.mock('next/navigation', async (importActual) => ({
  ...(await importActual<typeof import('next/navigation')>()),
  unauthorized: vi.fn(() => {
    throw new Error('unauthorized')
  }),
  notFound: vi.fn(() => {
    throw new Error('notFound')
  }),
  forbidden: vi.fn(() => {
    throw new Error('forbidden')
  }),
}))

beforeEach(() => {
  vi.mocked(unauthorized).mockClear()
  vi.mocked(notFound).mockClear()
  vi.mocked(forbidden).mockClear()
})

describe('classifyRefusal', () => {
  test.for([
    [new TRPCError({ code: 'UNAUTHORIZED' }), 'unauthorized'],
    [new TRPCError({ code: 'NOT_FOUND' }), 'not-found'],
    [new TRPCError({ code: 'FORBIDDEN' }), 'forbidden'],
    [new TRPCError({ code: 'BAD_REQUEST' }), 'failed'],
    [new TRPCError({ code: 'INTERNAL_SERVER_ERROR' }), 'failed'],
    [new Error('NOT_FOUND'), 'failed'],
    ['UNAUTHORIZED', 'failed'],
  ] as const)('%s is %s', ([error, refusal]) => {
    expect(classifyRefusal(error)).toBe(refusal)
  })
})

describe('routeRefusal', () => {
  test('UNAUTHORIZED shows the 401 page', () => {
    expect(() => routeRefusal(new TRPCError({ code: 'UNAUTHORIZED' }))).toThrow('unauthorized')
    expect(unauthorized).toHaveBeenCalledOnce()
    expect(notFound).not.toHaveBeenCalled()
  })

  test('FORBIDDEN shows the 403 page', () => {
    expect(() => routeRefusal(new TRPCError({ code: 'FORBIDDEN' }))).toThrow('forbidden')
    expect(forbidden).toHaveBeenCalledOnce()
    expect(notFound).not.toHaveBeenCalled()
  })

  test('NOT_FOUND shows the 404 page', () => {
    expect(() => routeRefusal(new TRPCError({ code: 'NOT_FOUND' }))).toThrow('notFound')
    expect(notFound).toHaveBeenCalledOnce()
    expect(unauthorized).not.toHaveBeenCalled()
  })

  test('any other failure is a fixed message with no cause and nothing of the original', () => {
    const secret = 'duplicate key value violates "uq_users_username" (ada@example.test)'
    const error = new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: secret,
      cause: new Error(secret),
    })

    let thrown: unknown
    try {
      routeRefusal(error)
    } catch (e) {
      thrown = e
    }

    expect(thrown).toBeInstanceOf(ServerCallError)
    expect(thrown).toMatchObject({ message: 'API call failed: INTERNAL_SERVER_ERROR' })
    expect((thrown as Error).cause).toBeUndefined()
    expect(JSON.stringify(thrown, Object.getOwnPropertyNames(thrown))).not.toContain('ada@')
    expect(unauthorized).not.toHaveBeenCalled()
    expect(notFound).not.toHaveBeenCalled()
  })

  test('a thrown value that is not a TRPCError is UNKNOWN', () => {
    expect(() => routeRefusal(new Error('boom'))).toThrow('API call failed: UNKNOWN')
  })
})
