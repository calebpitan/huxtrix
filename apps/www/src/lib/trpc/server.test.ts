import type { DatabaseSession } from '@hux/datasource'
import { insertAsset, insertDraft, insertUser } from '@hux/datasource/testing'
import type { Storage, TRPCSession } from '@hux/trpc'
import { createMemoryStorage, testSession } from '@hux/trpc/testing'

import { expect, vi } from 'vitest'

import { test } from '../../../test/database'
import { getServerTRPC } from './server'

// The in-process caller reads the database, the session and the storage from these modules, as the
// route does. The mocks hand it this file's test database, the session and a memory store.
const state = vi.hoisted(() => ({
  database: undefined as DatabaseSession | undefined,
  session: null as TRPCSession | null,
  storage: undefined as Storage | undefined,
}))

vi.mock('@/lib/datasource', () => ({
  get database() {
    if (!state.database) throw new Error('Set state.database before calling the API')
    return state.database
  },
}))

vi.mock('@/lib/auth/server', () => ({
  getSession: () => Promise.resolve(state.session),
}))

vi.mock('@/lib/storage', () => ({
  getStorage: () => state.storage,
}))

test("asset.listForDraft in process reaches the app's storage", async ({ tx }) => {
  state.database = tx
  state.storage = createMemoryStorage({ imagesBaseUrl: 'https://images.in-process.test' })
  const ada = await insertUser(tx)
  state.session = testSession(ada)
  const draft = await insertDraft(tx, ada.id)
  const image = await insertAsset(tx, ada.id, {
    draftId: draft.id,
    status: 'ready',
    key: 'i/in-process.png',
    width: 4,
    height: 3,
  })

  const { images } = await getServerTRPC().caller.asset.listForDraft({ draftId: draft.id })

  // A URL on the store's image host: without the storage, the call answers storage-unavailable.
  expect(images).toMatchObject([
    { id: image.id, url: 'https://images.in-process.test/i/in-process.png' },
  ])
})
