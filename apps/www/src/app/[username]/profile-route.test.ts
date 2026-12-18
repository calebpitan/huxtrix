import type { Database } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { RequestTRPC } from '@hux/trpc'

import { beforeEach, describe, expect, test as plain, vi } from 'vitest'

import { getServerTRPC } from '@/lib/trpc/server'

import { test } from '../../../test/database'
import ProfilePage, { generateMetadata } from './page'

// The in-process caller reads `database` and the session from these two modules.
const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  request: undefined as RequestTRPC | undefined,
  memo: new Map<string, unknown>(),
}))

vi.mock('@/lib/datasource', () => ({
  get database() {
    if (!state.database) throw new Error('Set state.database before calling')
    return state.database
  },
}))

vi.mock('@/lib/auth/server', () => ({
  getSession: () => Promise.resolve(null),
}))

// One request object per test, counted: each `user.getByUsername` asks for it once.
vi.mock('@/lib/trpc/server', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/trpc/server')>()
  return {
    getServerTRPC: vi.fn(() => {
      state.request ??= actual.getServerTRPC()
      return state.request
    }),
  }
})

// React's `cache` is a pass-through outside a render. This stand-in keeps one result per string
// arguments for the test, as one request's render does.
vi.mock('react', async (importActual) => {
  const actual = await importActual<typeof import('react')>()
  return {
    ...actual,
    cache:
      <A extends unknown[], R>(fn: (...args: A) => R) =>
      (...args: A): R => {
        if (args.some((arg) => typeof arg !== 'string')) return fn(...args)
        const key = JSON.stringify(args)
        if (!state.memo.has(key)) state.memo.set(key, fn(...args))
        return state.memo.get(key) as R
      },
  }
})

vi.mock('next/navigation', async (importActual) => ({
  ...(await importActual<typeof import('next/navigation')>()),
  notFound: vi.fn(() => {
    throw new Error('notFound')
  }),
}))

const calls = () => vi.mocked(getServerTRPC).mock.calls.length
const props = (username: string) => ({ params: Promise.resolve({ username }) })

beforeEach(() => {
  state.request = undefined
  state.memo.clear()
  vi.mocked(getServerTRPC).mockClear()
})

describe('one profile request, one user.getByUsername', () => {
  test('a profile: the metadata and the page share one call', async ({ db }) => {
    state.database = db
    await insertUser(db, { username: 'ada', givenName: 'Ada', familyName: 'Lovelace' })

    expect(await generateMetadata(props('ada'))).toMatchObject({ title: 'Ada Lovelace — Huxtrix' })
    await expect(ProfilePage(props('ada'))).resolves.toBeTruthy()
    expect(calls()).toBe(1)
  })

  test('a missing profile: the metadata and the 404 share one call', async ({ db }) => {
    state.database = db

    expect(await generateMetadata(props('nobodyhere'))).toEqual({
      title: 'Profile not found — Huxtrix',
    })
    await expect(ProfilePage(props('nobodyhere'))).rejects.toThrow('notFound')
    expect(calls()).toBe(1)
  })

  plain('a reserved path makes no call at all', async () => {
    expect(await generateMetadata(props('settings'))).toEqual({ title: 'Page not found — Huxtrix' })
    await expect(ProfilePage(props('settings'))).rejects.toThrow('notFound')
    expect(calls()).toBe(0)
  })
})
