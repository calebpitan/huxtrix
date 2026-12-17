import { describe, expect, test } from 'vitest'

import { describeChain } from './failure'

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

class DrizzleQueryError extends Error {}

describe('describeChain', () => {
  test('keeps classes, codes and names, and no message, detail or where', () => {
    const driver = new PostgresError(`duplicate key: ${SECRET}`)
    const query = new DrizzleQueryError(`Failed query: update "users"\nparams: ${SECRET}`, {
      cause: driver,
    })
    const chain = describeChain(query, { frames: true })

    expect(JSON.stringify(chain)).not.toContain(SECRET)
    expect(JSON.stringify(chain)).not.toContain('Failed query')
    expect(chain.map((link) => link.type)).toEqual(['DrizzleQueryError', 'PostgresError'])
    expect(chain[1]).toMatchObject({
      code: '23505',
      constraint: 'uq_users_username',
      table: 'users',
      routine: '_bt_check_unique',
    })
    expect(chain[1]?.frames?.length).toBeGreaterThan(0)
  })

  test('keeps no frames when asked not to', () => {
    expect(describeChain(new Error(SECRET), { frames: false })[0]?.frames).toBeUndefined()
  })

  test.for([
    ['ECONNREFUSED', 'ECONNREFUSED'],
    ['40P01', '40P01'],
    ['a sentence', undefined],
    ['lower_case', undefined],
    ['A'.repeat(41), undefined],
  ] as const)('keeps the code %s only when it is a short code token', ([code, kept]) => {
    const error = Object.assign(new Error('x'), { code })
    expect(describeChain(error, { frames: false })[0]?.code).toBe(kept)
  })

  test('bounds the chain, even when it loops', () => {
    let error = new Error('bottom')
    for (let i = 0; i < 50; i++) error = new Error(`level ${i}`, { cause: error })
    expect(describeChain(error, { frames: false })).toHaveLength(6)

    const loop = new Error('a')
    const other = new Error('b', { cause: loop })
    loop.cause = other
    expect(describeChain(loop, { frames: false })).toHaveLength(2)
  })

  test('goes on with what expand leads to, and takes a finished link as it is', () => {
    const inner = new RangeError(SECRET)
    const outer = new Error('outer')
    const chain = describeChain(outer, {
      frames: false,
      expand: (value) =>
        value !== outer
          ? undefined
          : [{ value: inner, kind: 'die' }, { link: { type: 'Interrupt', kind: 'interrupt' } }],
    })
    expect(chain.map(({ type, kind }) => [type, kind])).toEqual([
      ['Error', undefined],
      ['Interrupt', 'interrupt'],
      ['RangeError', 'die'],
    ])
  })
})

describe('frames', () => {
  test('are the frames after a message that spans lines', () => {
    const error = new Error(`first line\n    at ${SECRET}\nlast line`)
    const frames = describeChain(error, { frames: true })[0]?.frames ?? []
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.join('\n')).not.toContain(SECRET)
    expect(frames.length).toBeLessThanOrEqual(8)
  })

  test('are left out when the stack does not hold the message', () => {
    const error = new Error('real')
    error.stack = `Error: ${SECRET}\n    at somewhere`
    expect(describeChain(error, { frames: true })[0]?.frames).toBeUndefined()
  })
})
