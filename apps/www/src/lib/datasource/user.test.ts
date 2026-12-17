import { beforeEach, describe, expect, test, vi } from 'vitest'

const fetchQuery = vi.fn(() => Promise.resolve(null))

vi.mock('@hux/trpc', () => ({ getQueryClient: () => ({ fetchQuery }) }))
vi.mock('../auth/server', () => ({ auth: () => Promise.resolve(null) }))
vi.mock('../trpc/server', () => ({
  trpc: { user: { getByUsername: { queryOptions: (input: unknown) => ({ input }) } } },
}))

const { getUserByUsername } = await import('./user')

describe('getUserByUsername', () => {
  beforeEach(() => {
    fetchQuery.mockClear()
  })

  test.each(['bookmarks', 'Settings', 'REWARDS', 'notifications'])(
    'the reserved path %s is nobody, with no procedure call',
    async (username) => {
      expect(await getUserByUsername(username)).toBeNull()
      expect(fetchQuery).not.toHaveBeenCalled()
    },
  )

  test.each(['@ada', 'a'.repeat(5_000), 'ada\u0000'])(
    'an impossible username is nobody, with no procedure call',
    async (username) => {
      expect(await getUserByUsername(username)).toBeNull()
      expect(fetchQuery).not.toHaveBeenCalled()
    },
  )

  test('an unreserved name is looked up once', async () => {
    await getUserByUsername('nobodyhere')
    expect(fetchQuery).toHaveBeenCalledTimes(1)
  })
})
