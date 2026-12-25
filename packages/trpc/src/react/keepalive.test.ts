import { describe, expect, test, vi } from 'vitest'

import { KEEPALIVE_MAX_BYTES } from '../limits'
import { type FetchFunction, KeepaliveBudgetError, createKeepaliveFetch } from './keepalive'

/** A fetch whose calls the test answers, in any order. */
function deferredFetch() {
  const pending: Array<{ init?: RequestInit; resolve: () => void; reject: () => void }> = []
  const fetchImpl = vi.fn<FetchFunction>(
    (_input, init) =>
      new Promise<Response>((resolve, reject) => {
        pending.push({
          init,
          resolve: () => resolve(new Response('{}')),
          reject: () => reject(new TypeError('Failed to fetch')),
        })
      }),
  )
  return { fetchImpl, pending }
}

const URL_ = 'http://127.0.0.1/api/trpc/draft.save'

describe('createKeepaliveFetch', () => {
  test('sends with keepalive, keeping the rest of init', async () => {
    const { fetchImpl, pending } = deferredFetch()
    const keepaliveFetch = createKeepaliveFetch(fetchImpl)

    const response = keepaliveFetch(URL_, { method: 'POST', body: '{"json":1}' })
    pending[0]?.resolve()
    await response

    expect(fetchImpl).toHaveBeenCalledWith(URL_, {
      method: 'POST',
      body: '{"json":1}',
      keepalive: true,
    })
  })

  test('the budget is 64 KiB', () => {
    expect(KEEPALIVE_MAX_BYTES).toBe(65_536)
  })

  test('the size is the UTF-8 length of the body: a body at the budget goes, one byte over does not', async () => {
    const { fetchImpl, pending } = deferredFetch()
    const keepaliveFetch = createKeepaliveFetch(fetchImpl, 10)

    // 'é' is two bytes: 8 + 2 = 10.
    const atBudget = keepaliveFetch(URL_, { body: 'aaaaaaaaé' })
    pending[0]?.resolve()
    await atBudget

    await expect(keepaliveFetch(URL_, { body: 'aaaaaaaaaé' })).rejects.toBeInstanceOf(
      KeepaliveBudgetError,
    )
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test('requests in flight share the budget and give it back when they settle, also on failure', async () => {
    const { fetchImpl, pending } = deferredFetch()
    const keepaliveFetch = createKeepaliveFetch(fetchImpl, 100)

    const first = keepaliveFetch(URL_, { body: 'x'.repeat(60) })
    const refused = keepaliveFetch(URL_, { body: 'x'.repeat(41) })
    await expect(refused).rejects.toMatchObject({ bytes: 41, inFlightBytes: 60 })

    const second = keepaliveFetch(URL_, { body: 'x'.repeat(40) })
    expect(fetchImpl).toHaveBeenCalledTimes(2)

    pending[0]?.reject()
    await expect(first).rejects.toThrow('Failed to fetch')
    const third = keepaliveFetch(URL_, { body: 'x'.repeat(60) })
    expect(fetchImpl).toHaveBeenCalledTimes(3)

    pending[1]?.resolve()
    pending[2]?.resolve()
    await Promise.all([second, third])
    const fourth = keepaliveFetch(URL_, { body: 'x'.repeat(100) })
    pending[3]?.resolve()
    await fourth
    expect(fetchImpl).toHaveBeenCalledTimes(4)
  })

  test('beside a request in flight, the bytes count: a body whose length fits the room left and whose bytes do not is refused', async () => {
    const { fetchImpl, pending } = deferredFetch()
    const keepaliveFetch = createKeepaliveFetch(fetchImpl, 100)

    const first = keepaliveFetch(URL_, { body: 'x'.repeat(60) })
    // 30 characters, 60 bytes: the length fits the 40 left, the bytes do not, nor the budget alone.
    const multiByte = 'é'.repeat(30)
    await expect(keepaliveFetch(URL_, { body: multiByte })).rejects.toMatchObject({
      bytes: 60,
      inFlightBytes: 60,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    pending[0]?.resolve()
    await first
  })

  test('a body longer than the room left is refused without encoding it', async () => {
    const { fetchImpl } = deferredFetch()
    const keepaliveFetch = createKeepaliveFetch(fetchImpl, 100)
    const encode = vi.spyOn(TextEncoder.prototype, 'encode')
    try {
      await expect(keepaliveFetch(URL_, { body: 'x'.repeat(101) })).rejects.toMatchObject({
        bytes: 101,
        inFlightBytes: 0,
      })
      expect(encode).not.toHaveBeenCalled()
      expect(fetchImpl).not.toHaveBeenCalled()
    } finally {
      encode.mockRestore()
    }
  })

  test('a body that is not a string is refused, not guessed at', async () => {
    const { fetchImpl } = deferredFetch()
    const keepaliveFetch = createKeepaliveFetch(fetchImpl)
    await expect(keepaliveFetch(URL_, { body: new Blob(['x']) })).rejects.toBeInstanceOf(
      KeepaliveBudgetError,
    )
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test('without a fetch passed in, the global one is read at each call', async () => {
    const first = vi.fn<FetchFunction>(() => Promise.resolve(new Response('1')))
    const second = vi.fn<FetchFunction>(() => Promise.resolve(new Response('2')))
    const keepaliveFetch = createKeepaliveFetch()
    try {
      vi.stubGlobal('fetch', first)
      await keepaliveFetch(URL_, { body: 'a' })
      vi.stubGlobal('fetch', second)
      await keepaliveFetch(URL_, { body: 'a' })
    } finally {
      vi.unstubAllGlobals()
    }
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })
})
