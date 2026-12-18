import type { Database } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { RequestTRPC, TRPCSession } from '@hux/trpc'
import { testSession } from '@hux/trpc/testing'

import { beforeEach, describe, expect, test as plain, vi } from 'vitest'

import { test } from '../../../test/database'
import { ServerCallError } from '../trpc/refusal'
import { getServerTRPC } from '../trpc/server'
import { getSessionUser, getUserByUsername } from './user'

// The in-process caller reads `database` and the session from these two modules. The mocks hand it
// this file's test database and the session the test picks.
const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  session: null as TRPCSession | null,
  request: undefined as RequestTRPC | undefined,
}))

vi.mock('@/lib/datasource', () => ({
  get database() {
    if (!state.database) throw new Error('Set state.database before calling')
    return state.database
  },
}))

vi.mock('@/lib/auth/server', () => ({
  getSession: () => Promise.resolve(state.session),
}))

// React's `cache` is a pass-through in a test; this keeps one request object per test, as one
// render would, so a test can look into the query client the lookups used.
vi.mock('../trpc/server', async (importActual) => {
  const actual = await importActual<typeof import('../trpc/server')>()
  return {
    // Counted: a name that is no username must not reach the caller.
    getServerTRPC: vi.fn(() => {
      state.request ??= actual.getServerTRPC()
      return state.request
    }),
  }
})

beforeEach(() => {
  state.session = null
  state.request = undefined
  vi.mocked(getServerTRPC).mockClear()
})

// The caller is built once with the first database it reads, so every test here uses the
// commit-mode `db`: the file's one handle, truncated after each test.
test("getSessionUser reads the signed-in visitor's own account, in process", async ({ db }) => {
  state.database = db
  const user = await insertUser(db, { username: 'ada' })
  state.session = testSession(user)

  const read = await getSessionUser()

  expect(read).toMatchObject({ id: user.id, username: user.username })
  expect(read).not.toHaveProperty('email')
})

plain('getSessionUser is null when no one is signed in', async () => {
  expect(await getSessionUser()).toBeNull()
})

test('a failed getSessionUser reaches Next as a fixed ServerCallError, with no cause', async ({
  db,
}) => {
  state.database = db
  // A session whose account is gone: the read is refused.
  state.session = testSession({ id: '01JF0000000000000000000GNE', email: 'gone@example.test' })

  const failure: unknown = await getSessionUser().then(
    () => null,
    (error: unknown) => error,
  )

  expect(failure).toBeInstanceOf(ServerCallError)
  expect(failure).toMatchObject({ message: 'API call failed: NOT_FOUND' })
  expect(failure).not.toHaveProperty('cause')
})

test('getUserByUsername reads an account, and is null for a username no one has', async ({
  db,
}) => {
  state.database = db
  const username = 'grace'
  const user = await insertUser(db, { username })

  expect(await getUserByUsername(username)).toMatchObject({ id: user.id, username })
  expect(await getUserByUsername(`${username}x`)).toBeNull()
})

test('getUserByUsername still rejects a failure that is not NOT_FOUND', async ({ db }) => {
  state.database = db

  // Not a string: the input is refused before any read, as a caller's bad value would be.
  await expect(getUserByUsername(42 as never)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
})

test("getUserByUsername leaves nothing in the request's query client, found or not", async ({
  db,
}) => {
  state.database = db
  await insertUser(db, { username: 'grace' })

  await getUserByUsername('grace')
  await getUserByUsername('nobody')

  // A query there would be dehydrated for the browser, and a rejected one logged by Next.
  expect(getServerTRPC().queryClient.getQueryCache().getAll()).toEqual([])
})

describe('getUserByUsername asks nothing for a name no account can hold (#77)', () => {
  plain.each(['bookmarks', 'Settings', 'REWARDS', 'notifications', 'robots.txt'])(
    'the reserved path %s is nobody, with no procedure call',
    async (username) => {
      expect(await getUserByUsername(username)).toBeNull()
      expect(getServerTRPC).not.toHaveBeenCalled()
    },
  )

  plain.each(['@ada', 'a'.repeat(5_000), 'ada\u0000'])(
    'an impossible username is nobody, with no procedure call',
    async (username) => {
      expect(await getUserByUsername(username)).toBeNull()
      expect(getServerTRPC).not.toHaveBeenCalled()
    },
  )

  test('an unreserved unknown name is looked up once', async ({ db }) => {
    state.database = db
    expect(await getUserByUsername('nobodyhere')).toBeNull()
    expect(getServerTRPC).toHaveBeenCalledTimes(1)
  })
})
