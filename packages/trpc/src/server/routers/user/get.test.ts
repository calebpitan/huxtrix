import type { RowWriter } from '@hux/datasource/testing'
import { insertAccount, insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import type { TRPCResponse } from '../../../testing'
import {
  createTestCaller,
  fetchTRPC,
  readTRPCResponse,
  testSession,
  trpcBatchRequest,
  trpcQueryRequest,
} from '../../../testing'

/** Every key a public user response may hold (#81). */
const PUBLIC_KEYS = [
  'avatar',
  'createdAt',
  'id',
  'names',
  'socials',
  'summary',
  'updatedAt',
  'username',
]

const CREATED_AT = new Date('2026-01-02T03:04:05.000Z')
const UPDATED_AT = new Date('2026-02-03T04:05:06.000Z')
const VERIFIED_AT = new Date('2026-01-02T03:05:00.000Z')

/** The profile owner, with a verified email and one linked account, and another user. */
async function seedUsers(db: RowWriter) {
  const owner = await insertUser(db, {
    email: 'owner-81@example.test',
    emailVerified: VERIFIED_AT,
    givenName: 'Ada',
    familyName: 'Lovelace',
    name: 'Ada Lovelace',
    username: 'ada',
    image: 'https://cdn.example.test/ada.png',
    socials: {
      x: 'https://x.com/ada',
      ig: 'https://instagram.com/ada',
      yt: 'https://youtube.com/@ada',
      tiktok: 'https://tiktok.com/@ada',
    },
    summary: 'Wrote the first program.',
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  })
  await insertAccount(db, owner.id)
  const other = await insertUser(db, { email: 'other-81@example.test', username: 'grace' })

  return { owner, other }
}

interface WireEntry {
  result?: { data?: { json?: unknown; meta?: { values?: Record<string, unknown> } } }
}

/** What leaves the server: the raw body holds no address and no private key. */
function expectNoPrivateFields(read: TRPCResponse, email: string) {
  expect(read.status).toBe(200)
  expect(read.text).not.toContain(email)
  expect(read.text).not.toContain('"email"')
  expect(read.text).not.toContain('"accounts"')
  expect(read.text).not.toContain('"sessions"')
}

/** The superjson meta of every result names only the two date fields. */
function expectMetaOnlyDates(read: TRPCResponse) {
  const entries = JSON.parse(read.text) as WireEntry[]
  expect(entries.length).toBeGreaterThan(0)

  for (const entry of entries) {
    const values = entry.result?.data?.meta?.values ?? {}
    expect(Object.keys(values).sort()).toEqual(['createdAt', 'updatedAt'])
    expect(Object.values(values)).toEqual([['Date'], ['Date']])
  }
}

function expectPublicShape(read: TRPCResponse) {
  for (const result of read.results) {
    expect(result.ok).toBe(true)
    if (!result.ok) continue
    expect(Object.keys(result.data as object).sort()).toEqual(PUBLIC_KEYS)
  }
}

describe('public user queries over HTTP', () => {
  test('signed out, user.getByUsername sends only the public shape', async ({ db }) => {
    const { owner } = await seedUsers(db)

    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('user.getByUsername', { username: 'ada' }), {
        db,
        session: null,
      }),
    )

    expectNoPrivateFields(read, owner.email)
    expectPublicShape(read)
    expectMetaOnlyDates(read)
  })

  test('signed out, user.getByID sends only the public shape', async ({ db }) => {
    const { owner } = await seedUsers(db)

    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('user.getByID', { id: owner.id }), { db, session: null }),
    )

    expectNoPrivateFields(read, owner.email)
    expectPublicShape(read)
    expectMetaOnlyDates(read)
  })

  test('signed in as a different user, both queries send only the public shape', async ({ db }) => {
    const { owner, other } = await seedUsers(db)
    const session = testSession(other)

    for (const request of [
      trpcQueryRequest('user.getByUsername', { username: 'ada' }),
      trpcQueryRequest('user.getByID', { id: owner.id }),
    ]) {
      const read = await readTRPCResponse(await fetchTRPC(request, { db, session }))

      expectNoPrivateFields(read, owner.email)
      expectPublicShape(read)
      expectMetaOnlyDates(read)
    }
  })

  test('both queries in one batched GET send only the public shape', async ({ db }) => {
    const { owner } = await seedUsers(db)

    const read = await readTRPCResponse(
      await fetchTRPC(
        trpcBatchRequest(
          [
            { path: 'user.getByUsername', input: { username: 'ada' } },
            { path: 'user.getByID', input: { id: owner.id } },
          ],
          { method: 'GET' },
        ),
        { db, session: null },
      ),
    )

    expect(read.results).toHaveLength(2)
    expectNoPrivateFields(read, owner.email)
    expectPublicShape(read)
    expectMetaOnlyDates(read)
  })

  test('the profile page still gets every field it shows', async ({ db }) => {
    const { owner } = await seedUsers(db)

    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('user.getByUsername', { username: 'ada' }), {
        db,
        session: null,
      }),
    )

    expect(read.results).toEqual([
      {
        ok: true,
        data: {
          id: owner.id,
          avatar: 'https://cdn.example.test/ada.png',
          names: { first: 'Ada', last: 'Lovelace', name: 'Ada Lovelace' },
          socials: [
            { name: 'x', url: 'https://x.com/ada' },
            { name: 'ig', url: 'https://instagram.com/ada' },
            { name: 'yt', url: 'https://youtube.com/@ada' },
            { name: 'tiktok', url: 'https://tiktok.com/@ada' },
          ],
          summary: 'Wrote the first program.',
          username: 'ada',
          createdAt: CREATED_AT,
          updatedAt: UPDATED_AT,
        },
      },
    ])
  })
})

describe('public user queries through a caller', () => {
  test('caller.user.getByID returns no email, signed out or as another user', async ({ tx }) => {
    const { owner, other } = await seedUsers(tx)

    for (const session of [null, testSession(other)]) {
      const { caller, dispose } = await createTestCaller({ db: tx, session })
      onTestFinished(dispose)

      const user = await caller.user.getByID({ id: owner.id })

      expect(Object.keys(user).sort()).toEqual(PUBLIC_KEYS)
      expect(user).not.toHaveProperty('email')
      expect(user).not.toHaveProperty('accounts')
    }
  })
})
