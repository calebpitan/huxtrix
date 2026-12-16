import type { Database } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { TRPCSession } from '@hux/trpc'
import { readTRPCResponse, trpcBatchRequest } from '@hux/trpc/testing'

import { NextRequest } from 'next/server'
import { expect, vi } from 'vitest'

import { test } from '../../../../../test/database'
import { GET } from './route'

// The route reads `database` and `auth` from these two modules. The mocks hand it this file's
// test database and the session the test picks.
const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  session: null as TRPCSession | null,
}))

vi.mock('@/lib/datasource', () => ({
  get database() {
    if (!state.database) throw new Error('Set state.database before calling the route')
    return state.database
  },
}))

vi.mock('@/lib/auth/server', () => ({
  auth: () => Promise.resolve(state.session),
}))

test('a batched request through the route handler answers every call', async ({ db }) => {
  // Commit mode: the route opens its own transaction, which must see these rows.
  state.database = db
  const ada = await insertUser(db, { username: 'ada' })
  const grace = await insertUser(db, { username: 'grace' })

  const request = trpcBatchRequest(
    [
      { path: 'user.getByID', input: { id: ada.id } },
      { path: 'user.getByUsername', input: { username: 'grace' } },
    ],
    { method: 'GET' },
  )
  const response = await readTRPCResponse(await GET(new NextRequest(request)))

  expect(response.status).toBe(200)
  expect(response.results).toEqual([
    { ok: true, data: expect.objectContaining({ id: ada.id, username: 'ada' }) as unknown },
    { ok: true, data: expect.objectContaining({ id: grace.id, username: 'grace' }) as unknown },
  ])
})
