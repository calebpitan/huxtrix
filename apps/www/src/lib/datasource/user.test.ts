import type { Database } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { TRPCSession } from '@hux/trpc'
import { testSession } from '@hux/trpc/testing'

import { beforeEach, expect, test as plain, vi } from 'vitest'

import { test } from '../../../test/database'
import { getSessionUser, getUserByUsername } from './user'

// The in-process caller reads `database` and the session from these two modules. The mocks hand it
// this file's test database and the session the test picks.
const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  session: null as TRPCSession | null,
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

beforeEach(() => {
  state.session = null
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
