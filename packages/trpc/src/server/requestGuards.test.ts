import { createTRPCClient, httpBatchLink } from '@trpc/client'

import superjson from 'superjson'
import { describe, expect, onTestFinished } from 'vitest'
import z from 'zod'

import { test } from '../../test/database'
import { TRPC_MAX_BATCH_SIZE } from '../limits'
import {
  type TRPCCall,
  TRPC_ENDPOINT,
  fetchTRPC,
  readTRPCResponse,
  testAuth,
  trpcBatchRequest,
} from '../testing'
import { createTRPCFetchHandler } from './handler'
import { REQUEST_MAX_BYTES } from './requestLimit'
import { createTRPCRouter, publicProcedure } from './trpc'

// The guards that run before any procedure, sent over HTTP as a client could write them by hand.

let runs = 0

const guardRouter = createTRPCRouter({
  guard: createTRPCRouter({
    // Walks its whole input, as output serialisation or a body cleaner would.
    size: publicProcedure.input(z.unknown()).mutation(({ input }) => {
      runs++
      return JSON.stringify(input).length
    }),
    ping: publicProcedure.query(() => {
      runs++
      return 'pong'
    }),
  }),
})

type Handler = ReturnType<typeof createTRPCFetchHandler>
type Db = Parameters<typeof fetchTRPC>[1]['db']

function handlerFor(db: Db): Handler {
  return createTRPCFetchHandler({
    endpoint: TRPC_ENDPOINT,
    router: guardRouter,
    database: db,
    auth: testAuth(null),
  })
}

/** A POST of one call whose encoded input is written by hand, not by superjson. */
function rawCall(path: string, encoded: unknown): Request {
  return new Request(`http://localhost${TRPC_ENDPOINT}/${path}?batch=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ 0: encoded }),
  })
}

/** The next request through the same handler still works. */
async function expectHandlerStillServes(handler: Handler) {
  const read = await readTRPCResponse(
    await handler(trpcBatchRequest([{ path: 'guard.ping' }], { method: 'GET' })),
  )
  expect(read.results).toEqual([{ ok: true, data: 'pong' }])
}

function resetRuns() {
  runs = 0
  onTestFinished(() => {
    runs = 0
  })
}

describe('the input transformer, over HTTP', () => {
  test('refuses an input nested 10,000 deep with 400 input-too-deep', async ({ db }) => {
    const handler = handlerFor(db)
    const deep = `${'['.repeat(10_000)}${']'.repeat(10_000)}`
    const request = new Request(`http://localhost${TRPC_ENDPOINT}/guard.size?batch=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: `{"0":{"json":${deep}}}`,
    })

    const read = await readTRPCResponse(await handler(request))

    expect(read.status).toBe(400)
    expect(read.results).toMatchObject([
      { ok: false, error: { code: 'BAD_REQUEST', reason: 'input-too-deep' } },
    ])
    await expectHandlerStillServes(handler)
  })

  test('never builds a cycle from shared references', async ({ db }) => {
    const handler = handlerFor(db)
    const cycle = { json: { a: { b: null } }, meta: { referentialEqualities: { a: ['a.b'] } } }

    const read = await readTRPCResponse(await handler(rawCall('guard.size', cycle)))

    expect(read.results).toEqual([{ ok: true, data: JSON.stringify({ a: { b: null } }).length }])
    await expectHandlerStillServes(handler)
  })

  test('never builds a graph that doubles at every level, and answers at once', async ({ db }) => {
    const handler = handlerFor(db)
    // 40 levels of { l, r }; each level's `r` would point at its `l`, so 2^40 paths applied.
    let json: unknown = null
    for (let i = 0; i < 40; i++) json = { l: json, r: null }
    const equalities: Record<string, string[]> = {}
    for (let level = 0; level < 39; level++) {
      const at = Array.from({ length: level }, () => 'l')
      equalities[[...at, 'l'].join('.')] = [[...at, 'r'].join('.')]
    }

    const started = performance.now()
    const read = await readTRPCResponse(
      await handler(rawCall('guard.size', { json, meta: { referentialEqualities: equalities } })),
    )

    expect(read.results).toEqual([{ ok: true, data: JSON.stringify(json).length }])
    expect(performance.now() - started).toBeLessThan(500)
    await expectHandlerStillServes(handler)
  })

  test('refuses an annotation superjson cannot apply with 400', async ({ db }) => {
    const handler = handlerFor(db)
    const unknownClass = { json: { a: {} }, meta: { values: { a: [['class', 'Nope']] } } }
    const pollution = { json: { a: 1 }, meta: { values: { '__proto__.a': ['undefined'] } } }

    const read = await readTRPCResponse(
      await handler(
        new Request(`http://localhost${TRPC_ENDPOINT}/guard.size,guard.size?batch=1`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ 0: unknownClass, 1: pollution }),
        }),
      ),
    )

    expect(read.results.map((result) => (result.ok ? 'ok' : result.error.code))).toEqual([
      'BAD_REQUEST',
      'BAD_REQUEST',
    ])
    expect(Object.prototype).not.toHaveProperty('a')
    await expectHandlerStillServes(handler)
  })
})

describe('the byte cap, over HTTP', () => {
  test('refuses a body over the cap with 413 request-too-large', async ({ db }) => {
    resetRuns()
    const handler = handlerFor(db)
    const text = 'a'.repeat(REQUEST_MAX_BYTES)

    const read = await readTRPCResponse(
      await handler(trpcBatchRequest([{ path: 'guard.size', input: { text } }])),
    )

    expect(read.status).toBe(413)
    expect(read.results).toMatchObject([
      { ok: false, error: { code: 'PAYLOAD_TOO_LARGE', reason: 'request-too-large' } },
    ])
    expect(runs).toBe(0)
    await expectHandlerStillServes(handler)
  })

  test('lets a body under the cap through', async ({ db }) => {
    const text = 'a'.repeat(REQUEST_MAX_BYTES - 100)
    const read = await readTRPCResponse(
      await fetchTRPC(trpcBatchRequest([{ path: 'guard.size', input: { text } }]), {
        db,
        session: null,
        router: guardRouter,
      }),
    )
    expect(read.results).toEqual([{ ok: true, data: JSON.stringify({ text }).length }])
  })
})

describe('the batch size', () => {
  test(`refuses a batch of ${TRPC_MAX_BATCH_SIZE + 1} calls whole, running none`, async ({
    db,
  }) => {
    resetRuns()
    const calls: TRPCCall[] = Array.from({ length: TRPC_MAX_BATCH_SIZE + 1 }, () => ({
      path: 'guard.size',
      input: {},
    }))

    const response = await fetchTRPC(trpcBatchRequest(calls), {
      db,
      session: null,
      router: guardRouter,
    })

    expect(response.status).toBe(400)
    expect(runs).toBe(0)
  })

  test(`runs a batch of ${TRPC_MAX_BATCH_SIZE} calls`, async ({ db }) => {
    resetRuns()
    const calls: TRPCCall[] = Array.from({ length: TRPC_MAX_BATCH_SIZE }, () => ({
      path: 'guard.size',
      input: {},
    }))

    const read = await readTRPCResponse(
      await fetchTRPC(trpcBatchRequest(calls), { db, session: null, router: guardRouter }),
    )

    expect(read.results.every((result) => result.ok)).toBe(true)
    expect(runs).toBe(TRPC_MAX_BATCH_SIZE)
  })

  test('the client splits a larger batch into requests the server accepts', async ({ db }) => {
    resetRuns()
    const handler = handlerFor(db)
    const batches: number[] = []
    const client = createTRPCClient<typeof guardRouter>({
      links: [
        httpBatchLink({
          url: `http://localhost${TRPC_ENDPOINT}`,
          transformer: superjson,
          maxItems: TRPC_MAX_BATCH_SIZE,
          fetch: async (url, init) => {
            const request = new Request(url, init ?? undefined)
            batches.push(new URL(request.url).pathname.split(',').length)
            return handler(request)
          },
        }),
      ],
    })

    const count = TRPC_MAX_BATCH_SIZE * 2 + 1
    const results = await Promise.all(
      Array.from({ length: count }, (_, i) => client.guard.size.mutate({ i })),
    )

    expect(results).toHaveLength(count)
    expect(batches).toEqual([TRPC_MAX_BATCH_SIZE, TRPC_MAX_BATCH_SIZE, 1])
    expect(runs).toBe(count)
  })
})
