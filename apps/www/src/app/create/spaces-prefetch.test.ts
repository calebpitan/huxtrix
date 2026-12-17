import type { Database } from '@hux/datasource'
import { insertSpaces, insertUser } from '@hux/datasource/testing'
import type { RequestTRPC, TRPCSession } from '@hux/trpc'
import { makeQueryClient } from '@hux/trpc/react'
import { testSession } from '@hux/trpc/testing'
import { hydrate } from '@tanstack/react-query'

import { beforeEach, expect, test as plain, vi } from 'vitest'

import { test } from '../../../test/database'
import { SPACE_LIST_KEY } from '../../../test/spaces-key'
import { prefetchSpaces } from './spaces-prefetch'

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

vi.mock('@/lib/trpc/server', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/trpc/server')>()
  return {
    getServerTRPC: () => {
      state.request ??= actual.getServerTRPC()
      return state.request
    },
  }
})

beforeEach(() => {
  state.session = null
  state.request = undefined
})

test("the list reaches the browser's query client under space.list's key", async ({ db }) => {
  state.database = db
  state.session = testSession(await insertUser(db))
  const spaces = await insertSpaces(db, [{ name: 'Tech' }, { name: 'Food' }])

  const dehydrated = await prefetchSpaces()
  if (!dehydrated) throw new Error('expected the list')

  // Hydrated as the browser's client does, superjson included.
  const browser = makeQueryClient()
  hydrate(browser, dehydrated)
  const names = browser.getQueryData<{ name: string }[]>(SPACE_LIST_KEY)?.map((s) => s.name)
  // The migrations seed spaces of their own; these two are among them.
  expect(names).toEqual(expect.arrayContaining(spaces.map((space) => space.name)))
})

plain('a failed read sends nothing, so the browser asks for the list itself', async () => {
  const caller = { space: { list: () => Promise.reject(new Error('down')) } }
  state.request = { caller } as unknown as RequestTRPC

  await expect(prefetchSpaces()).resolves.toBeNull()
})
