import type { Database } from '@hux/datasource'
import { insertDraft, insertUser } from '@hux/datasource/testing'
import type { RequestTRPC, TRPCSession } from '@hux/trpc'
import { makeQueryClient } from '@hux/trpc/react'
import { testSession } from '@hux/trpc/testing'
import { hydrate } from '@tanstack/react-query'

import { beforeEach, expect, test as plain, vi } from 'vitest'

import { test } from '../../../test/database'
import { DRAFT_LIST_KEY } from '../../../test/drafts-key'
import { prefetchDrafts } from './drafts-prefetch'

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

// The layout's own parts, which this file does not test: the editor's barrel loads a stylesheet
// Node cannot, and the sign-in check reads the session.
vi.mock('@/compositions/editor', () => ({
  TextEditorProvider: ({ children }: { children: unknown }) => children,
}))
vi.mock('./sign-in', () => ({ requireSignIn: () => Promise.resolve() }))
vi.mock('./spaces-prefetch', () => ({ prefetchSpaces: () => Promise.resolve(null) }))

beforeEach(() => {
  state.session = null
  state.request = undefined
})

test("the list reaches the browser's query client under draft.list's key, its times as dates", async ({
  db,
}) => {
  state.database = db
  const author = await insertUser(db)
  state.session = testSession(author)
  const updatedAt = new Date('2026-12-17T20:00:00Z')
  const draft = await insertDraft(db, author.id, { title: 'Kept', updatedAt })

  const dehydrated = await prefetchDrafts()
  if (!dehydrated) throw new Error('expected the list')

  // Hydrated as the browser's client does, superjson included.
  const browser = makeQueryClient()
  hydrate(browser, dehydrated)
  expect(browser.getQueryData(DRAFT_LIST_KEY)).toEqual([
    { id: draft.id, type: 'article', title: 'Kept', updatedAt },
  ])
})

const failingRequest = () =>
  ({
    caller: { draft: { list: () => Promise.reject(new Error('down')) } },
  }) as unknown as RequestTRPC

plain('a failed read sends nothing, so the browser asks for the list itself', async () => {
  state.request = failingRequest()

  await expect(prefetchDrafts()).resolves.toBeNull()
})

plain('a failed read never fails the create layout: it renders with no drafts state', async () => {
  state.request = failingRequest()
  const { default: CreateLayout } = await import('./layout')

  const tree = await CreateLayout({ children: 'page', sidebar: 'sidebar', appbar: 'appbar' })

  // The outer boundary carries the spaces, the inner one the drafts: both null here.
  const spaces = tree.props as { state: unknown; children: { props: { state: unknown } } }
  expect(spaces.state).toBeNull()
  expect(spaces.children.props.state).toBeNull()
})
