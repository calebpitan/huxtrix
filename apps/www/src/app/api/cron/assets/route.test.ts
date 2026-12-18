import { type Database } from '@hux/datasource'
import { insertAsset, insertUser } from '@hux/datasource/testing'
import type { Storage } from '@hux/trpc'
import { createMemoryStorage } from '@hux/trpc/testing'

import { describe, expect, onTestFinished, vi } from 'vitest'

import { test } from '../../../../../test/database'
import { GET } from './route'

const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  storage: undefined as Storage | undefined,
}))

vi.mock('@/lib/datasource', () => ({
  get database() {
    if (!state.database) throw new Error('Set state.database before calling the route')
    return state.database
  },
}))

vi.mock('@/lib/storage', () => ({
  getStorage: () => state.storage,
}))

const SECRET = 'a-cron-secret-for-tests'

function request(authorization?: string) {
  const headers = new Headers()
  if (authorization !== undefined) headers.set('authorization', authorization)
  return new Request('http://localhost/api/cron/assets', { headers })
}

function withSecret(secret: string | undefined) {
  vi.stubEnv('CRON_SECRET', secret)
  onTestFinished(() => {
    vi.unstubAllEnvs()
    state.storage = undefined
  })
}

describe('GET /api/cron/assets', () => {
  test.for([
    ['no header', undefined],
    ['a wrong secret', `Bearer wrong`],
    ['the secret without Bearer', SECRET],
  ] as const)('answers 401 with no body for %s', async ([, authorization], { db }) => {
    state.database = db
    state.storage = createMemoryStorage()
    withSecret(SECRET)

    const response = await GET(request(authorization))

    expect(response.status).toBe(401)
    expect(await response.text()).toBe('')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  test('answers 401 to everyone when CRON_SECRET is unset', async ({ db }) => {
    state.database = db
    state.storage = createMemoryStorage()
    withSecret(undefined)

    expect((await GET(request('Bearer '))).status).toBe(401)
    expect((await GET(request('Bearer undefined'))).status).toBe(401)
  })

  test('answers 503 when the app has no storage', async ({ db }) => {
    state.database = db
    withSecret(SECRET)

    const response = await GET(request(`Bearer ${SECRET}`))

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'storage-unavailable' })
  })

  test('with the secret, runs the cleanup and answers its counts', async ({ db }) => {
    state.database = db
    state.storage = createMemoryStorage()
    withSecret(SECRET)
    const user = await insertUser(db)
    await insertAsset(db, user.id, { createdAt: new Date(Date.now() - 25 * 3_600_000) })

    const response = await GET(request(`Bearer ${SECRET}`))

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = (await response.json()) as Record<string, unknown>
    expect(body).toMatchObject({ removedOrphans: 0, failedObjects: 0, more: false })
    expect(body.removedPending).toBeGreaterThanOrEqual(1)
  })
})
