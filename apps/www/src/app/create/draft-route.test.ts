import type { Database } from '@hux/datasource'
import { ulid } from '@hux/datasource/schema'
import {
  insertArticle,
  insertAsset,
  insertDraft,
  insertPost,
  insertSpace,
  insertUser,
} from '@hux/datasource/testing'
import type { RequestTRPC, Storage, TRPCSession } from '@hux/trpc'
import { testSession } from '@hux/trpc/testing'
import { TRPCError } from '@trpc/server'

import { beforeEach, describe, expect, test as plain, vi } from 'vitest'

import { notFoundMetadata, unauthorizedMetadata } from '@/compositions/error/metadata'
import { ServerCallError } from '@/lib/trpc/refusal'

import { test } from '../../../test/database'
import { createMetadata, draftRouteMetadata, enterDraftRoute, readDraftRoute } from './draft-route'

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

// One memory store for the file: the in-process API is built once, on its first call, with the
// storage it is handed then.
const storage = vi.hoisted(() => ({ current: undefined as Storage | undefined }))
vi.mock('@/lib/storage', async () => {
  const { createMemoryStorage } = await import('@hux/trpc/testing')
  storage.current ??= createMemoryStorage({ imagesBaseUrl: 'https://images.route.test' })
  return { getStorage: () => storage.current }
})

// One request object per test, as one render would have; a test may set a stand-in.
vi.mock('@/lib/trpc/server', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/trpc/server')>()
  return {
    getServerTRPC: () => {
      state.request ??= actual.getServerTRPC()
      return state.request
    },
  }
})

// The real interrupts need Next's runtime (and unauthorized() its authInterrupts flag). Like them,
// the stand-ins throw, so nothing after the call runs.
vi.mock('next/navigation', async (importActual) => ({
  ...(await importActual<typeof import('next/navigation')>()),
  notFound: vi.fn(() => {
    throw new Error('404')
  }),
  unauthorized: vi.fn(() => {
    throw new Error('401')
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect ${path}`)
  }),
  permanentRedirect: vi.fn((path: string) => {
    throw new Error(`permanent redirect ${path}`)
  }),
}))

beforeEach(() => {
  state.session = null
  state.request = undefined
})

/** A stand-in request whose `draft.get` rejects with `error`. */
function failingRequest(error: Error): RequestTRPC {
  const caller = { draft: { get: () => Promise.reject(error) } }
  return { caller } as unknown as RequestTRPC
}

describe('an id the page refuses before any call', () => {
  plain.for(['nope', '01JF000000000000000000000', '01JF000000000000000000000A/x', ''])(
    '%j is the 404 page, and the API is never called',
    async (draftId) => {
      await expect(readDraftRoute(draftId)).resolves.toEqual({ kind: 'not-found' })
      await expect(enterDraftRoute(draftId, 'edit')).rejects.toThrow('404')
      await expect(draftRouteMetadata(draftId, createMetadata)).resolves.toBe(notFoundMetadata)
      expect(state.request).toBeUndefined()
    },
  )

  // `/create/drafts` is its own page. Next routes `/create/drafts/publish` by pattern to
  // `[draftId]/publish` with `drafts` as the id, and `/create/Drafts` to `[draftId]`: neither is a
  // ULID in any spelling, so both are the 404 page with no call, never a redirect to the list.
  plain.for([
    ['drafts', 'publish'],
    ['Drafts', 'edit'],
    ['Drafts', 'publish'],
  ] as const)(
    '/create/%s on the %s step is the 404 page, with no call',
    async ([draftId, step]) => {
      await expect(readDraftRoute(draftId)).resolves.toEqual({ kind: 'not-found' })
      await expect(enterDraftRoute(draftId, step)).rejects.toThrow('404')
      expect(state.request).toBeUndefined()
    },
  )
})

describe('an id in another spelling', () => {
  const id = '01JF0VA11DAT10N0000000D001'

  plain.for([
    ['lower case', id.toLowerCase()],
    ['mixed case', '01jf0VA11DAT10N0000000d001'],
  ] as const)(
    'in %s goes, permanently, to the same step of the upper-case id, and the API is never called',
    async ([, spelled]) => {
      await expect(readDraftRoute(spelled)).resolves.toEqual({ kind: 'respelled', draftId: id })
      await expect(enterDraftRoute(spelled, 'edit')).rejects.toThrow(
        `permanent redirect /create/${id}`,
      )
      await expect(enterDraftRoute(spelled, 'publish')).rejects.toThrow(
        `permanent redirect /create/${id}/publish`,
      )
      await expect(draftRouteMetadata(spelled, createMetadata)).resolves.toBe(createMetadata)
      expect(state.request).toBeUndefined()
    },
  )
})

// The caller is built once with the first database it reads, so every database test here uses the
// commit-mode `db`: the file's one handle, truncated after each test.
describe('draft.get through the real router', () => {
  test("the author's own draft opens with what the editor reads, and no timestamps", async ({
    db,
  }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    state.session = testSession(author)
    const body = [{ type: 'p', children: [{ text: 'Saved.' }] }]
    const draft = await insertDraft(db, author.id, {
      title: 'Mine',
      subtitle: 'Sub',
      body,
      tags: ['react'],
      revision: 3,
    })

    const route = await enterDraftRoute(draft.id, 'edit')

    expect(route).toEqual({
      kind: 'draft',
      loaded: {
        id: draft.id,
        revision: 3,
        type: 'article',
        title: 'Mine',
        subtitle: 'Sub',
        body,
        bodyFormat: 1,
        spaceId: null,
        tags: ['react'],
        visibility: 'everyone',
        rewardsEnabled: draft.rewardsEnabled,
        coverAssetId: null,
        media: [],
        images: { images: [], complete: true },
      },
    })
    await expect(draftRouteMetadata(draft.id, createMetadata)).resolves.toBe(createMetadata)
  })

  test("the author's draft comes with its ready images, and whether that is all", async ({
    db,
  }) => {
    state.database = db
    const author = await insertUser(db)
    state.session = testSession(author)
    const draft = await insertDraft(db, author.id)
    const image = await insertAsset(db, author.id, {
      draftId: draft.id,
      status: 'ready',
      key: 'i/route.png',
      width: 4,
      height: 3,
    })
    await insertAsset(db, author.id, { draftId: draft.id, status: 'pending' })

    const route = await enterDraftRoute(draft.id, 'edit')

    expect(route.kind === 'draft' && route.loaded.images).toEqual({
      images: [{ id: image.id, url: 'https://images.route.test/i/route.png', width: 4, height: 3 }],
      complete: true,
    })
  })

  test('a fault reading the images still opens the draft, its images unknown', async ({ db }) => {
    state.database = db
    const author = await insertUser(db)
    state.session = testSession(author)
    const draft = await insertDraft(db, author.id)
    const { caller } = await vi
      .importActual<typeof import('@/lib/trpc/server')>('@/lib/trpc/server')
      .then((actual) => actual.getServerTRPC())
    const asset = { listForDraft: () => Promise.reject(new Error('the store fell over')) }
    state.request = { caller: { draft: caller.draft, asset } } as unknown as RequestTRPC

    const route = await enterDraftRoute(draft.id, 'edit')

    expect(route).toMatchObject({ kind: 'draft', loaded: { id: draft.id, images: null } })
  })

  test('the images are asked for beside the draft, not after it answers', async ({ db }) => {
    state.database = db
    const author = await insertUser(db)
    state.session = testSession(author)
    const draft = await insertDraft(db, author.id)
    const { caller } = await vi
      .importActual<typeof import('@/lib/trpc/server')>('@/lib/trpc/server')
      .then((actual) => actual.getServerTRPC())
    const order: string[] = []
    const draftApi = {
      get: async (input: { id: string }) => {
        order.push('draft.get asked')
        const answer = await caller.draft.get(input)
        order.push('draft.get answered')
        return answer
      },
    }
    const asset = {
      listForDraft: (input: { draftId: string }) => {
        order.push('asset.listForDraft asked')
        return caller.asset.listForDraft(input)
      },
    }
    state.request = { caller: { draft: draftApi, asset } } as unknown as RequestTRPC

    const route = await enterDraftRoute(draft.id, 'edit')

    expect(route).toMatchObject({ kind: 'draft' })
    expect(order.indexOf('asset.listForDraft asked')).toBeLessThan(
      order.indexOf('draft.get answered'),
    )
  })

  test('an id no one holds opens empty even when its images are refused', async ({ db }) => {
    state.database = db
    state.session = testSession(await insertUser(db))
    const { caller } = await vi
      .importActual<typeof import('@/lib/trpc/server')>('@/lib/trpc/server')
      .then((actual) => actual.getServerTRPC())
    const asset = { listForDraft: () => Promise.reject(new Error('no such draft')) }
    state.request = { caller: { draft: caller.draft, asset } } as unknown as RequestTRPC

    await expect(enterDraftRoute(ulid(), 'edit')).resolves.toEqual({ kind: 'new' })
  })

  test('an id no one holds opens an empty editor at that id', async ({ db }) => {
    state.database = db
    state.session = testSession(await insertUser(db))

    await expect(enterDraftRoute(ulid(), 'edit')).resolves.toEqual({ kind: 'new' })
  })

  test.for(['a draft', 'a published post'] as const)(
    "an id someone else holds as %s is the 404 page, with the 404's title",
    async (held, { db }) => {
      state.database = db
      const owner = await insertUser(db)
      state.session = testSession(await insertUser(db))
      const id =
        held === 'a draft'
          ? (await insertDraft(db, owner.id)).id
          : (await insertPost(db, owner.id)).draftId

      await expect(enterDraftRoute(id, 'edit')).rejects.toThrow('404')
      await expect(draftRouteMetadata(id, createMetadata)).resolves.toBe(notFoundMetadata)
    },
  )

  test("the author's published article sends them to the article", async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    state.session = testSession(author)
    const space = await insertSpace(db)
    const draftId = ulid()
    await insertArticle(db, author.id, space.id, { draftId, slug: 'my-hack' })

    await expect(enterDraftRoute(draftId, 'edit')).rejects.toThrow('redirect /ada/my-hack')
  })

  test("the author's published short post sends them to the post, by its id", async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    state.session = testSession(author)
    const draftId = ulid()
    const post = await insertPost(db, author.id, { draftId, slug: null })

    await expect(enterDraftRoute(draftId, 'edit')).rejects.toThrow(`redirect /ada/${post.id}`)
  })

  test('a published draft whose author has no username is the 404 page', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: null })
    state.session = testSession(author)
    const draftId = ulid()
    await insertPost(db, author.id, { draftId })

    await expect(enterDraftRoute(draftId, 'edit')).rejects.toThrow('404')
  })

  test("signed out, it is the 401 page, with the 401's title", async ({ db }) => {
    state.database = db
    const id = ulid()

    await expect(enterDraftRoute(id, 'edit')).rejects.toThrow('401')
    await expect(draftRouteMetadata(id, createMetadata)).resolves.toBe(unauthorizedMetadata)
  })
})

describe('a failure that is not a refusal', () => {
  plain.for([
    ['a fault', new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Saved words leaked' })],
    ['a NOT_FOUND with no reason', new TRPCError({ code: 'NOT_FOUND', message: 'Saved words' })],
    ['an input refusal', new TRPCError({ code: 'BAD_REQUEST', message: '[{"path":["id"]}]' })],
  ] as const)('%s is a ServerCallError with a fixed message', async ([, error]) => {
    state.request = failingRequest(error)

    const failure: unknown = await readDraftRoute(ulid()).then(
      () => null,
      (thrown: unknown) => thrown,
    )

    expect(failure).toBeInstanceOf(ServerCallError)
    expect(failure).toMatchObject({ message: `API call failed: ${error.code}` })
    expect(failure).not.toHaveProperty('cause')
  })
})
