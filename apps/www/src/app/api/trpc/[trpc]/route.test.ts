import { type Database, sql, ulid } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import { CONFIRM_BUDGET_MS, CONFIRM_LEASE_SECONDS, type TRPCSession } from '@hux/trpc'
import {
  draftSave,
  readTRPCResponse,
  testSession,
  trpcBatchRequest,
  trpcQueryRequest,
  updateProfileInput,
} from '@hux/trpc/testing'

import { NextRequest } from 'next/server'
import { expect, onTestFinished, vi } from 'vitest'

import { test } from '../../../../../test/database'
import { GET, POST, maxDuration } from './route'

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

test('a batched save and a refused save: the save is committed, the refusal has its own error', async ({
  db,
}) => {
  state.database = db
  const ada = await insertUser(db, { givenName: 'Before', username: 'ada' })
  await insertUser(db, { username: 'grace' })
  state.session = testSession(ada)
  onTestFinished(() => {
    state.session = null
  })

  const request = trpcBatchRequest([
    { path: 'user.updateProfile', input: updateProfileInput('After') },
    { path: 'user.updateUsername', input: { data: { username: 'grace' } } },
  ])
  const response = await readTRPCResponse(await POST(new NextRequest(request)))

  expect(response.status).toBe(207)
  expect(response.results).toEqual([
    { ok: true, data: expect.objectContaining({ id: ada.id }) as unknown },
    { ok: false, error: expect.objectContaining({ code: 'CONFLICT' }) as unknown },
  ])
  const [row] = await db.execute<{ given_name: string; username: string }>(
    sql`SELECT given_name, username FROM users WHERE id = ${ada.id}`,
  )
  expect(row).toEqual({ given_name: 'After', username: 'ada' })
})

test('a confirm claim outlives the function by 30 s or more, and its budget ends inside it', () => {
  // A claim shorter than the function could expire while its confirm still runs, letting a second
  // confirm in; a budget past it would be cut off by Vercel instead of answering.
  expect(CONFIRM_LEASE_SECONDS).toBeGreaterThanOrEqual(maxDuration + 30)
  expect(CONFIRM_BUDGET_MS).toBeLessThan(maxDuration * 1000)
})

test('a first draft save through POST, then the draft through GET', async ({ db }) => {
  state.database = db
  const ada = await insertUser(db)
  state.session = testSession(ada)
  onTestFinished(() => {
    state.session = null
  })
  const id = ulid()

  const saved = await readTRPCResponse(
    await POST(
      new NextRequest(
        trpcBatchRequest([
          { path: 'draft.save', input: draftSave(id, { changes: { title: 'Through the route' } }) },
        ]),
      ),
    ),
  )
  expect(saved.status).toBe(200)
  expect(saved.results).toMatchObject([{ ok: true, data: { status: 'saved', id, revision: 1 } }])

  const read = await readTRPCResponse(
    await GET(new NextRequest(trpcQueryRequest('draft.get', { id }))),
  )
  expect(read.status).toBe(200)
  expect(read.results).toMatchObject([
    { ok: true, data: { status: 'draft', draft: { id, title: 'Through the route', revision: 1 } } },
  ])
})
