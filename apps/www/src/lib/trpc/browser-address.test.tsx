// @vitest-environment-options {"url":"http://127.0.0.1:3170/create"}
//
// The page is not jsdom's default `http://localhost:3000`, which is the very address the browser
// used to be handed by mistake: a test on the default would pass against the bug.
import { TRPCReactProvider, useTRPC } from '@hux/trpc/react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const PAGE_ORIGIN = 'http://127.0.0.1:3170'

// Only the request matters, so the response never arrives.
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

function SpaceList() {
  const trpc = useTRPC()
  useQuery(trpc.space.list.queryOptions())
  return null
}

function UsernameButton() {
  const trpc = useTRPC()
  const mutation = useMutation(trpc.user.updateUsername.mutationOptions())

  const handleRename = () => {
    mutation.mutate({ id: 'user-1', data: { username: 'ada' } })
  }

  return (
    <button type="button" onClick={handleRename}>
      Rename
    </button>
  )
}

/** The first request sent, as written and as the page resolves it. */
async function firstRequest() {
  await waitFor(() => expect(fetchSpy).toHaveBeenCalled())
  const [input, init] = fetchSpy.mock.calls[0] ?? []
  // tRPC passes the address as a string, exactly as its link built it.
  expect(typeof input).toBe('string')
  const written = typeof input === 'string' ? input : ''
  return { written, resolved: new URL(written, window.location.href), method: init?.method }
}

test("sends queries to the page's own origin", async () => {
  render(
    <TRPCReactProvider>
      <SpaceList />
    </TRPCReactProvider>,
  )

  const { written, resolved, method } = await firstRequest()

  expect(window.location.origin).toBe(PAGE_ORIGIN)
  expect(written.startsWith('/api/trpc/space.list?')).toBe(true)
  expect(resolved.origin).toBe(PAGE_ORIGIN)
  expect(method).toBe('GET')
})

test("sends mutations to the page's own origin", async () => {
  render(
    <TRPCReactProvider>
      <UsernameButton />
    </TRPCReactProvider>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
  const { written, resolved, method } = await firstRequest()

  expect(written.startsWith('/api/trpc/user.updateUsername?')).toBe(true)
  expect(resolved.origin).toBe(PAGE_ORIGIN)
  expect(method).toBe('POST')
})
