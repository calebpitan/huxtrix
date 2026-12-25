import { TRPCClientError, createTRPCClient } from '@trpc/client'

import superjson from 'superjson'
import { describe, expect, test, vi } from 'vitest'

import { KEEPALIVE_MAX_BYTES, TRPC_MAX_BATCH_SIZE } from '../limits'
import type { AppRouter } from '../server/routers/app'
import { type FetchFunction, KeepaliveBudgetError } from './keepalive'
import { createAppLinks } from './links'

const ID = '01KCZZZZZZZZZZZZZZZZZZZZ00'
const BASE = 'http://127.0.0.1/api/trpc'

/** The URL a fetch was called with */
function urlOf(input: RequestInfo | URL | undefined): URL {
  if (input === undefined) throw new Error('fetch was not called')
  return new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
}

const answer = { status: 'saved', id: ID, revision: 1, savedAt: new Date(0) }

/** A fetch that answers every call `answer`, in the shape of the link that sent it. */
function answeringFetch() {
  return vi.fn<FetchFunction>((input) => {
    const url = urlOf(input)
    const result = { result: { data: superjson.serialize(answer) } }
    const batched = url.searchParams.get('batch') === '1'
    const count = url.pathname.replace('/api/trpc/', '').split(',').length
    const body = batched ? Array.from({ length: count }, () => result) : result
    return Promise.resolve(
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }),
    )
  })
}

function client(fetchImpl: FetchFunction) {
  return createTRPCClient<AppRouter>({ links: createAppLinks({ fetch: fetchImpl, url: BASE }) })
}

function input(text = 'hello') {
  return {
    id: ID,
    baseRevision: 0,
    saveId: ID,
    changes: { title: 'T', body: [{ type: 'p', children: [{ text }] }] },
  }
}

describe('createAppLinks', () => {
  test('a call with keepalive in its context goes alone, with keepalive, as {"json": input}', async () => {
    const fetchImpl = answeringFetch()
    const result = await client(fetchImpl).draft.save.mutate(input(), {
      context: { keepalive: true },
    })

    expect(result).toEqual(answer)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(urlOf(url).pathname).toBe('/api/trpc/draft.save')
    expect(urlOf(url).searchParams.get('batch')).toBeNull()
    expect(init?.keepalive).toBe(true)
    // superjson adds no `meta` for a plain JSON input: the body is the input wrapped, nothing more.
    expect(init?.body).toBe(JSON.stringify({ json: input() }))
  })

  test('a call without it goes through the batch link, without keepalive, six bytes larger', async () => {
    const fetchImpl = answeringFetch()
    await client(fetchImpl).draft.save.mutate(input())

    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(urlOf(url).searchParams.get('batch')).toBe('1')
    expect(init?.keepalive).toBeUndefined()
    expect(init?.body).toBe(JSON.stringify({ 0: { json: input() } }))
    const body = typeof init?.body === 'string' ? init.body : ''
    expect(body.length - JSON.stringify({ json: input() }).length).toBe(6)
  })

  test('over the budget the call fails with KeepaliveBudgetError as its cause, and nothing is sent', async () => {
    const fetchImpl = answeringFetch()
    const big = input('x'.repeat(KEEPALIVE_MAX_BYTES))

    const error: unknown = await client(fetchImpl)
      .draft.save.mutate(big, { context: { keepalive: true } })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TRPCClientError)
    expect((error as TRPCClientError<AppRouter>).cause).toBeInstanceOf(KeepaliveBudgetError)
    expect(fetchImpl).not.toHaveBeenCalled()

    // The same call without keepalive goes.
    await client(fetchImpl).draft.save.mutate(big)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test('the batch link still splits at the batch size', async () => {
    const fetchImpl = answeringFetch()
    const trpc = client(fetchImpl)
    await Promise.all(
      Array.from({ length: TRPC_MAX_BATCH_SIZE + 1 }, () => trpc.draft.save.mutate(input())),
    )
    const sizes = fetchImpl.mock.calls.map(
      ([url]) => urlOf(url).pathname.replace('/api/trpc/', '').split(',').length,
    )
    expect(sizes.sort((a, b) => b - a)).toEqual([TRPC_MAX_BATCH_SIZE, 1])
  })
})
