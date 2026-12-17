import type { Database } from '@hux/datasource'
import { insertArticle, insertPost, insertSpace, insertUser } from '@hux/datasource/testing'
import type { RequestTRPC, TRPCSession } from '@hux/trpc'
import { testSession } from '@hux/trpc/testing'

import { forbidden, notFound, permanentRedirect } from 'next/navigation'
import { beforeEach, describe, expect, test as plain, vi } from 'vitest'

import { getServerTRPC } from '@/lib/trpc/server'

import { test } from '../../../../test/database'
import PostPage from './page'
import { postMetadata } from './post-metadata'
import { readDecodedPostRoute, readPostRoute } from './post-route'

// The in-process caller reads `database` and the session from these two modules.
const state = vi.hoisted(() => ({
  database: undefined as Database | undefined,
  session: null as TRPCSession | null,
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
  getSession: () => Promise.resolve(state.session),
}))

// One request object per test, counted: each `post.get` the route makes asks for it once.
vi.mock('@/lib/trpc/server', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/trpc/server')>()
  return {
    getServerTRPC: vi.fn(() => {
      state.request ??= actual.getServerTRPC()
      return state.request
    }),
  }
})

// React's `cache` is a pass-through outside a render. This stand-in keeps one result per
// string arguments for the test, as one request's render does, so the test can count the calls the
// metadata, the page and the not-found file make together.
vi.mock('react', async (importActual) => {
  const actual = await importActual<typeof import('react')>()
  return {
    ...actual,
    cache:
      <A extends unknown[], R>(fn: (...args: A) => R) =>
      (...args: A): R => {
        // Only calls keyed by strings, as the post route's are; any other passes through.
        if (args.some((arg) => typeof arg !== 'string')) return fn(...args)
        const key = JSON.stringify(args)
        if (!state.memo.has(key)) state.memo.set(key, fn(...args))
        return state.memo.get(key) as R
      },
  }
})

// The real interrupts refuse to run outside a render. Like them, the stand-ins throw.
vi.mock('next/navigation', async (importActual) => ({
  ...(await importActual<typeof import('next/navigation')>()),
  forbidden: vi.fn(() => {
    throw new Error('forbidden')
  }),
  notFound: vi.fn(() => {
    throw new Error('notFound')
  }),
  permanentRedirect: vi.fn((to: string) => {
    throw new Error(`308 ${to}`)
  }),
}))

vi.mock('@/compositions/post/katex-styles', () => ({}))

const calls = () => vi.mocked(getServerTRPC).mock.calls.length

beforeEach(() => {
  state.session = null
  state.request = undefined
  state.memo.clear()
  vi.mocked(getServerTRPC).mockClear()
})

describe('a reserved first segment never calls the API (#77)', () => {
  plain.for(['bookmarks', 'Settings', 'REWARDS', 'notifications', 'search'])(
    '/%s/anything is the page 404, with no call',
    async (username) => {
      expect(await readPostRoute(username, 'anything')).toEqual({ kind: 'reserved' })
      expect(postMetadata({ kind: 'reserved' })).toEqual({ title: 'Page not found — Huxtrix' })
      expect(calls()).toBe(0)
    },
  )

  plain('a name that can never be a username is nobody, with no call', async () => {
    expect(await readPostRoute('%40ada', 'x')).toEqual({ kind: 'no-author', username: '@ada' })
    expect(await readPostRoute('a'.repeat(5_000), 'x')).toMatchObject({ kind: 'no-author' })
    expect(await readPostRoute('%E0%A4%A', 'x')).toEqual({ kind: 'no-author', username: '' })
    expect(calls()).toBe(0)
  })
})

describe('the params are decoded before the read (D8)', () => {
  test('%2F stays inside the segment, and an encoded space is a space', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    await insertArticle(db, author.id, space.id, { slug: 'a-b' })

    expect(await readPostRoute('ada', 'a%2Fb')).toEqual({ kind: 'no-post', username: 'ada' })
    expect(await readPostRoute('ada', 'two%20words')).toEqual({
      kind: 'no-post',
      username: 'ada',
    })
    expect(await readPostRoute('ada', 'a-b')).toMatchObject({ kind: 'post' })
  })
})

describe('one post.get per request, across the metadata, the page and the not-found file', () => {
  test('a readable post: metadata and page share one call', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    await insertArticle(db, author.id, space.id, { slug: 'hello' })

    await readPostRoute('ada', 'hello') // generateMetadata
    await readPostRoute('ada', 'hello') // the page
    expect(calls()).toBe(1)
  })

  test('a missing post: metadata, page and not-found share one call', async ({ db }) => {
    state.database = db
    await insertUser(db, { username: 'ada' })

    await readPostRoute('ada', 'gone%20post') // generateMetadata
    await readPostRoute('ada', 'gone%20post') // the page, which calls notFound()
    const route = await readDecodedPostRoute('ada', 'gone post') // not-found.tsx, from the path
    expect(route).toEqual({ kind: 'no-post', username: 'ada' })
    expect(calls()).toBe(1)
  })

  test('a missing author is the profile 404, from one call', async ({ db }) => {
    state.database = db

    expect(await readPostRoute('nobodyhere', 'x')).toEqual({
      kind: 'no-author',
      username: 'nobodyhere',
    })
    expect(await readDecodedPostRoute('nobodyhere', 'x')).toMatchObject({ kind: 'no-author' })
    expect(calls()).toBe(1)
  })
})

describe('one canonical address per post', () => {
  test('an article read by its id moves to its slug', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    const article = await insertArticle(db, author.id, space.id, { slug: 'by-slug' })

    expect(await readPostRoute('ada', article.id)).toMatchObject({
      kind: 'post',
      canonical: '/ada/by-slug',
      requested: `/ada/${article.id}`,
    })
    expect(await readPostRoute('ada', 'by-slug')).toMatchObject({
      canonical: '/ada/by-slug',
      requested: '/ada/by-slug',
    })
  })

  test('a short post read by its lower-case id moves to the upper-case one', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const post = await insertPost(db, author.id)

    expect(await readPostRoute('ada', post.id.toLowerCase())).toMatchObject({
      kind: 'post',
      canonical: `/ada/${post.id}`,
      requested: `/ada/${post.id.toLowerCase()}`,
    })
  })
})

describe('a refusal holds nothing of the post', () => {
  test('members-only to a stranger is forbidden, and its metadata is the 403 page’s', async ({
    db,
  }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    await insertArticle(db, author.id, space.id, {
      slug: 'backstage',
      visibility: 'space',
      title: 'MARK-TITLE',
      excerpt: 'MARK-EXCERPT',
    })

    const route = await readPostRoute('ada', 'backstage')
    expect(route).toEqual({ kind: 'forbidden' })
    expect(JSON.stringify(postMetadata(route))).not.toContain('MARK')
    expect(postMetadata(route)).toEqual({ title: 'Private — Huxtrix' })
  })

  test('the author reads their own members-only post', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    await insertArticle(db, author.id, space.id, { slug: 'backstage', visibility: 'space' })
    state.session = testSession(author)

    expect(await readPostRoute('ada', 'backstage')).toMatchObject({ kind: 'post' })
  })
})

describe('postMetadata', () => {
  test('an article: its title, its excerpt, and a relative canonical address', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    await insertArticle(db, author.id, space.id, {
      slug: 'engines',
      title: 'On engines',
      excerpt: 'Notes.',
    })

    expect(postMetadata(await readPostRoute('ada', 'engines'))).toEqual({
      title: 'On engines — Huxtrix',
      description: 'Notes.',
      alternates: { canonical: '/ada/engines' },
    })
  })

  test('a short post: the author and the start of its text', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, {
      username: 'ada',
      givenName: 'Ada',
      familyName: 'Lovelace',
    })
    const post = await insertPost(db, author.id, {
      body: [{ type: 'p', children: [{ text: 'first line\nsecond line' }] }],
    })

    expect(postMetadata(await readPostRoute('ada', post.id))).toMatchObject({
      title: 'Ada Lovelace: “first line second line” — Huxtrix',
    })
  })

  plain.for([
    [{ kind: 'no-author', username: 'x' }, 'Profile not found — Huxtrix'],
    [{ kind: 'no-post', username: 'x' }, 'Post not found — Huxtrix'],
  ] as const)('%o is titled %s', ([route, title]) => {
    expect(postMetadata(route)).toEqual({ title })
  })
})

describe('the page answers before it renders', () => {
  const page = (username: string, segment: string) =>
    PostPage({ params: Promise.resolve({ username, segment }) })

  test('403, 404, and 308 to the canonical address', async ({ db }) => {
    state.database = db
    const author = await insertUser(db, { username: 'ada' })
    const space = await insertSpace(db, { name: 'Engines' })
    const article = await insertArticle(db, author.id, space.id, { slug: 'by-slug' })
    await insertArticle(db, author.id, space.id, { slug: 'backstage', visibility: 'space' })

    await expect(page('ada', 'backstage')).rejects.toThrow('forbidden')
    await expect(page('ada', 'nothing-here')).rejects.toThrow('notFound')
    await expect(page('nobodyhere', 'x')).rejects.toThrow('notFound')
    await expect(page('settings', 'x')).rejects.toThrow('notFound')
    await expect(page('ada', article.id)).rejects.toThrow('308 /ada/by-slug')
    await expect(page('ada', 'by-slug')).resolves.toBeTruthy()
    expect(forbidden).toHaveBeenCalledTimes(1)
    expect(notFound).toHaveBeenCalledTimes(3)
    expect(permanentRedirect).toHaveBeenCalledTimes(1)
  })
})
