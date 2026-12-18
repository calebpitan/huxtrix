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

  test('describes a primitive by its type alone', () => {
    // A thrown string, or a string cause, is where a message ends up.
    expect(describeChain(SECRET, { frames: true })).toEqual([{ type: 'string' }])
    expect(describeChain(new Error('x', { cause: SECRET }), { frames: false })).toEqual([
      { type: 'Error' },
      { type: 'string' },
    ])
    expect(describeChain({ err: SECRET }, { frames: false })).toEqual([
      { type: 'Object' },
      { type: 'string' },
    ])
    expect(describeChain(87087, { frames: false })).toEqual([{ type: 'number' }])
    expect(describeChain(true, { frames: false })).toEqual([{ type: 'boolean' }])
  })

  test('names a class only by a name that is an identifier', () => {
    class Named extends Error {}
    Object.defineProperty(Named, 'name', { value: SECRET })
    const chain = describeChain(new Named('x'), { frames: false })
    expect(chain).toEqual([{ type: 'Object' }])
  })
})

describe('what a database error names', () => {
  // PL/pgSQL sets these to any text (`RAISE ... USING CONSTRAINT = ..., TABLE = ...`), so a row's
  // value can stand where a name should.
  const FIELDS = [
    ['constraint_name', 'constraint'],
    ['table_name', 'table'],
    ['column_name', 'column'],
    ['routine', 'routine'],
  ] as const
  const NOT_NAMES = ['users pkey', 'ada@example.test', 'a'.repeat(65)]

  test.for(FIELDS.flatMap(([key, field]) => NOT_NAMES.map((value) => [key, field, value])))(
    'drops %s (the link’s %s) when it is %s',
    ([key, field, value]) => {
      const error = Object.assign(new Error('x'), { [key]: value })
      const [link] = describeChain(error, { frames: false })
      expect(link).not.toHaveProperty(field)
      expect(JSON.stringify(link)).not.toContain(value)
    },
  )

  test.for(FIELDS)('keeps %s when it is a name', ([key, field]) => {
    const error = Object.assign(new Error('x'), { [key]: 'users_pkey' })
    expect(describeChain(error, { frames: false })[0]?.[field]).toBe('users_pkey')
  })
})

describe('the cause object Auth.js stores', () => {
  // `new AuthError(err)` stores `{ err, ...err.cause, ...extra }`: the spread of a database error
  // lands on this object, beside `err`.
  const DATABASE_KEYS = ['detail', 'where', 'hint', 'query', 'parameters', 'message', 'madeUp']
  // Shaped like an identifier, so that a rule on the shape of a value would let it through.
  const NAME = 'Ada_Lovelace_87'

  test('gives only its allowed keys and goes on with err', () => {
    const driver = new PostgresError(`duplicate key: ${SECRET}`)
    const query = new DrizzleQueryError(`Failed query\nparams: ${SECRET}`, { cause: driver })
    const cause: Record<string, unknown> = { err: query, provider: 'resend', code: '23505' }
    for (const key of DATABASE_KEYS) cause[key] = key === 'parameters' ? [NAME] : NAME
    class AdapterError extends Error {}
    const chain = describeChain(new AdapterError(undefined, { cause }), { frames: true })

    expect(JSON.stringify(chain)).not.toContain(SECRET)
    expect(JSON.stringify(chain)).not.toContain(NAME)
    expect(chain.map((link) => link.type)).toEqual([
      'AdapterError',
      'Object',
      'DrizzleQueryError',
      'PostgresError',
    ])
    expect(chain[1]).toEqual({ type: 'Object', provider: 'resend' })
  })

  test('drops an allowed key whose value is not a short identifier', () => {
    const chain = describeChain(
      { err: new Error('x'), provider: `${SECRET}@example.com` },
      {
        frames: false,
      },
    )
    expect(chain[0]).toEqual({ type: 'Object' })
    expect(chain[1]?.type).toBe('Error')
  })

  test('ends when its err leads back up the chain', () => {
    const first = new Error('first')
    const second = new Error('second', { cause: { err: first } })
    first.cause = { err: second }
    expect(describeChain(first, { frames: false }).map((link) => link.type)).toEqual([
      'Error',
      'Object',
      'Error',
      'Object',
    ])
  })

  test('stops a deep chain of them at six links', () => {
    let error = new Error('bottom')
    for (let i = 0; i < 50; i++) error = new Error(`level ${i}`, { cause: { err: error } })
    const chain = describeChain(error, { frames: false })
    expect(chain).toHaveLength(6)
    expect(chain.map((link) => link.type)).toEqual([
      'Error',
      'Object',
      'Error',
      'Object',
      'Error',
      'Object',
    ])
  })
})

describe('a link that throws when read', () => {
  test('does not break the line', () => {
    class HostileError extends Error {
      get code(): string {
        throw new Error(SECRET)
      }
      override get cause(): unknown {
        throw new Error(SECRET)
      }
    }
    const hostile = new HostileError('x')
    const proxy = new Proxy(
      {},
      {
        get: () => {
          throw new Error(SECRET)
        },
        has: () => {
          throw new Error(SECRET)
        },
        getPrototypeOf: () => {
          throw new Error(SECRET)
        },
      },
    )

    expect(describeChain(hostile, { frames: true })).toEqual([
      expect.objectContaining({ type: 'HostileError' }),
    ])
    expect(describeChain(new Error('x', { cause: proxy }), { frames: false })).toEqual([
      { type: 'Error' },
      { type: 'Object' },
    ])
    expect(
      describeChain(new Error('x'), {
        frames: false,
        expand: () => {
          throw new Error(SECRET)
        },
      }),
    ).toEqual([{ type: 'Error' }])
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

  test('are each cut to 200 characters', () => {
    const error = new Error('m')
    error.stack = `Error: m\n    at ${'f'.repeat(300)} (file.ts:1:1)`
    const [frame] = describeChain(error, { frames: true })[0]?.frames ?? []
    expect(frame).toHaveLength(200)
  })

  test('are left out when the stack does not hold the message', () => {
    const error = new Error('real')
    error.stack = `Error: ${SECRET}\n    at somewhere`
    expect(describeChain(error, { frames: true })[0]?.frames).toBeUndefined()
  })
})
