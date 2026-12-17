import { MultipleResultsFoundError, NoResultFoundError } from '@hux/datasource'
import { TRPCError } from '@trpc/server'

import { Cause } from 'effect'
import { describe, expect, test } from 'vitest'

import { describeFailure, framesOf, safeIssues } from './failureLog'
import { mapEffectError } from './mapEffectError'

const SECRET = 'an author’s words'

/** An error shaped like postgres.js's: content in `detail` and `where`, names elsewhere. */
class PostgresError extends Error {
  code = '23505'
  constraint_name = 'uq_users_username'
  table_name = 'users'
  column_name = undefined
  routine = '_bt_check_unique'
  detail = `Key (username)=(${SECRET}) already exists.`
  where = `JSON data, line 1: ${SECRET}`
}

describe('describeFailure', () => {
  test('keeps codes and names, and no message, detail or where', () => {
    const driver = new PostgresError(`duplicate key: ${SECRET}`)
    const query = new Error(`Failed query: update "users"\nparams: ${SECRET}`, { cause: driver })
    const summary = describeFailure(
      new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Unknown error', cause: query }),
      { frames: true },
    )

    expect(JSON.stringify(summary)).not.toContain(SECRET)
    expect(JSON.stringify(summary)).not.toContain('Failed query')
    expect(summary).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', httpStatus: 500, reason: null })
    expect(summary.failure.map((link) => link.type)).toEqual([
      'TRPCError',
      'Error',
      'PostgresError',
    ])
    expect(summary.failure[2]).toMatchObject({
      code: '23505',
      constraint: 'uq_users_username',
      table: 'users',
      routine: '_bt_check_unique',
    })
    expect(summary.failure[2]?.frames?.length).toBeGreaterThan(0)
  })

  test.for([
    ['ECONNREFUSED', 'ECONNREFUSED'],
    ['40P01', '40P01'],
    ['a sentence', undefined],
    ['lower_case', undefined],
    ['A'.repeat(41), undefined],
  ] as const)('keeps the code %s only when it is a short code token', ([code, kept]) => {
    const error = Object.assign(new Error('x'), { code })
    expect(describeFailure(error, { frames: false }).failure[0]?.code).toBe(kept)
  })

  test('reads the failures of an Effect cause a server fault was mapped from', () => {
    const fault = mapEffectError(
      Cause.combine(Cause.fail(new PostgresError(SECRET)), Cause.die(new RangeError(SECRET))),
    )
    const summary = describeFailure(fault, { frames: false })

    expect(JSON.stringify(summary)).not.toContain(SECRET)
    expect(summary.failure.map(({ type, kind }) => [type, kind])).toEqual([
      ['TRPCError', undefined],
      ['PostgresError', 'fail'],
      ['RangeError', 'die'],
    ])
  })

  test('bounds the chain, even when it loops', () => {
    let error = new Error('bottom')
    for (let i = 0; i < 50; i++) error = new Error(`level ${i}`, { cause: error })
    expect(describeFailure(error, { frames: false }).failure).toHaveLength(6)

    const loop = new Error('a')
    const other = new Error('b', { cause: loop })
    loop.cause = other
    expect(describeFailure(loop, { frames: false }).failure).toHaveLength(2)
  })

  test('logs at most ten issues, with the total, and no record key', () => {
    const issues = Array.from({ length: 12 }, (_, i) => ({
      code: 'invalid_type',
      path: ['counts', `${SECRET} ${i}`, i],
      message: 'Invalid input',
    }))
    const error = new TRPCError({
      code: 'BAD_REQUEST',
      cause: Object.assign(new Error(), { issues }),
    })
    const summary = describeFailure(error, { frames: false })

    expect(summary.issueCount).toBe(12)
    expect(summary.issues).toHaveLength(10)
    expect(summary.issues?.[0]).toEqual({ code: 'invalid_type', path: ['counts', '*', 0] })
    expect(JSON.stringify(summary)).not.toContain(SECRET)
  })
})

describe('safeIssues', () => {
  test('keeps a number or a short identifier as a path element, and nothing else', () => {
    const [issue] = safeIssues([
      { code: 'too_big', path: ['body', 0, 'x'.repeat(41), 'a b', '__proto__', Symbol('s'), 1.5] },
    ])
    expect(issue?.path).toEqual(['body', 0, '*', '*', '__proto__', '*', 1.5])
  })

  test('drops the message of an unknown key, which names the key', () => {
    const [issue] = safeIssues(
      [
        {
          code: 'unrecognized_keys',
          keys: [SECRET],
          path: [],
          message: `Unrecognized key: ${SECRET}`,
        },
      ],
      true,
    )
    expect(issue).toEqual({ code: 'unrecognized_keys', path: [], message: 'Unrecognized key' })
  })
})

describe('framesOf', () => {
  test('gives the frames after a message that spans lines', () => {
    const error = new Error(`first line\n    at ${SECRET}\nlast line`)
    const frames = framesOf(error) ?? []
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.join('\n')).not.toContain(SECRET)
    expect(frames.length).toBeLessThanOrEqual(8)
  })

  test('gives no frames when the stack does not hold the message', () => {
    const error = new Error('real')
    error.stack = `Error: ${SECRET}\n    at somewhere`
    expect(framesOf(error)).toBeUndefined()
  })
})

describe('mapEffectError', () => {
  test('never answers with the message of an error no domain knows', () => {
    const error = mapEffectError(Cause.fail(new Error(`Failed query: ${SECRET}`)))
    expect(error).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', message: 'Unknown error' })
  })

  test.for([
    [new NoResultFoundError(), 'NOT_FOUND', 'Not found'],
    [new MultipleResultsFoundError(), 'CONFLICT', 'Conflict'],
  ] as const)('keeps the code of %o with a fixed message', ([failure, code, message]) => {
    expect(mapEffectError(Cause.fail(failure))).toMatchObject({ code, message })
  })
})
