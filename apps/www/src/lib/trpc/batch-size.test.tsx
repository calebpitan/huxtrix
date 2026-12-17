// @vitest-environment-options {"url":"http://127.0.0.1:3170/create"}
//
// The app's own client, as `TRPCReactProvider` builds it, must split a batch the server would
// refuse: the handler answers a batch over `TRPC_MAX_BATCH_SIZE` calls with 400 and runs none.
import { TRPC_MAX_BATCH_SIZE } from '@hux/trpc'
import { TRPCReactProvider, useTRPC } from '@hux/trpc/react'
import { useQueries } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Only the requests matter, so no response ever arrives.
const fetchSpy = vi.fn(
  (_input: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(() => undefined),
)

beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy)
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchSpy.mockClear()
})

const CALLS = TRPC_MAX_BATCH_SIZE + 1

/** `CALLS` queries made in the same render, so the link batches them together. */
function ManyDrafts() {
  const trpc = useTRPC()
  const ids = Array.from(
    { length: CALLS },
    (_, i) => `01KCZZZZZZZZZZZZZZZZZZZZ${String(i).padStart(2, '0')}`,
  )
  useQueries({ queries: ids.map((id) => trpc.draft.get.queryOptions({ id })) })
  return null
}

/** How many procedures each request sent carries. */
function batchSizes(): number[] {
  return fetchSpy.mock.calls.map(([input]) => {
    const path = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      window.location.href,
    ).pathname
    return path.replace('/api/trpc/', '').split(',').length
  })
}

test(`the app's client splits ${CALLS} calls into batches of at most ${TRPC_MAX_BATCH_SIZE}`, async () => {
  render(
    <TRPCReactProvider>
      <ManyDrafts />
    </TRPCReactProvider>,
  )

  await waitFor(() => expect(batchSizes().reduce((a, b) => a + b, 0)).toBe(CALLS))

  expect(batchSizes().sort((a, b) => b - a)).toEqual([TRPC_MAX_BATCH_SIZE, 1])
})
