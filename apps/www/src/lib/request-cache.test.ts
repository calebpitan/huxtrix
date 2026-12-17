import { beforeEach, expect, test, vi } from 'vitest'

// React's `cache` holds a value for one Server Component render, and only under the `react-server`
// condition inside a render; anywhere else, this test included, it is a pass-through. So the
// stand-in below plays one render: it memoises each wrapped function until `newRender()`. That
// tests what matters (the session and the request object are each read once per render, and a new
// render reads them again) and fails if either module stops going through `cache`.
const render = vi.hoisted(() => {
  const memos = new Set<Map<string, unknown>>()
  return {
    newRender: () => {
      for (const memo of memos) memo.clear()
    },
    cache: <F extends (...args: never[]) => unknown>(fn: F): F => {
      const memo = new Map<string, unknown>()
      memos.add(memo)
      return ((...args: never[]) => {
        const key = JSON.stringify(args)
        if (!memo.has(key)) memo.set(key, fn(...args))
        return memo.get(key)
      }) as F
    },
  }
})

vi.mock('react', async (importActual) => ({
  ...(await importActual<typeof import('react')>()),
  cache: render.cache,
}))

const auth = vi.hoisted(() => vi.fn(() => Promise.resolve(null)))

// The real modules read the app's config, a database and the request's headers at import.
vi.mock('@hux/auth', () => ({
  initAuth: () => ({ auth, handlers: {}, signIn: vi.fn(), signOut: vi.fn() }),
}))
vi.mock('@/lib/config/server', () => ({
  config: { env: 'test', serverEmailAddress: 'noreply@example.test', baseUrl: 'http://x.test' },
}))
vi.mock('@/lib/datasource', () => ({ database: {} }))

const { getSession } = await import('./auth/server')
const { getServerTRPC } = await import('./trpc/server')

beforeEach(() => {
  render.newRender()
  auth.mockClear()
})

test('getSession reads the session once per render', async () => {
  await Promise.all([getSession(), getSession(), getSession()])
  expect(auth).toHaveBeenCalledTimes(1)

  render.newRender()
  await getSession()
  expect(auth).toHaveBeenCalledTimes(2)
})

test('getServerTRPC is one request object per render, and a new one for the next', () => {
  const first = getServerTRPC()
  expect(getServerTRPC()).toBe(first)

  render.newRender()
  const next = getServerTRPC()
  expect(next).not.toBe(first)
  expect(next.queryClient).not.toBe(first.queryClient)
})
