import { inspect } from 'node:util'

import { type DatabaseSession, PostTagModel, PostTagRepository, sql } from '@hux/datasource'
import type { RowWriter } from '@hux/datasource/testing'
import {
  insertArticle,
  insertAsset,
  insertPost,
  insertSpace,
  insertTags,
  insertUser,
} from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'

import { describe, expect, onTestFinished, vi } from 'vitest'

import { test } from '../../../../test/database'
import {
  createTestCaller,
  fetchTRPC,
  readTRPCResponse,
  testSession,
  trpcQueryRequest,
} from '../../../testing'
import { type Storage, unconfiguredStorage } from '../../../services/storage'


/** Every key a `post.get` answer may hold. */
const POST_KEYS = [
  'author',
  'body',
  'cover',
  'excerpt',
  'id',
  'media',
  'publishedAt',
  'readingMinutes',
  'slug',
  'space',
  'subtitle',
  'tags',
  'title',
  'type',
  'visibility',
  'wordCount',
]

/** What an author wrote, so a test can look for it where it must not be. */
const MARK = {
  title: 'MARK-TITLE-77',
  excerpt: 'MARK-EXCERPT-77',
  body: 'MARK-BODY-77',
}

const ready = (key: string) => ({ status: 'ready' as const, key, width: 800, height: 600 })

async function seed(db: RowWriter) {
  const author = await insertUser(db, { username: 'ada', givenName: 'Ada', familyName: 'Lovelace' })
  const stranger = await insertUser(db, { username: 'grace' })
  const space = await insertSpace(db, { name: 'Engines' })
  return { author, stranger, space }
}

/** Counts every statement a caller's handle is asked for. */
function counted(db: DatabaseSession) {
  let statements = 0
  const watched = new Set([
    'select',
    'query',
    'execute',
    'insert',
    'update',
    'delete',
    'transaction',
  ])
  const proxy = new Proxy(db, {
    get(target, prop, receiver): unknown {
      if (typeof prop === 'string' && watched.has(prop)) statements++
      const value: unknown = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? (value.bind(target) as unknown) : value
    },
  })
  return { db: proxy, statements: () => statements }
}

async function callerFor(
  db: DatabaseSession,
  viewer: { id: string; email: string } | null,
  storage?: Storage,
) {
  const { caller, dispose } = await createTestCaller({
    db,
    session: viewer ? testSession(viewer) : null,
    storage,
  })
  onTestFinished(dispose)
  return caller
}

describe('post.get reads a published post', () => {
  test('an article by slug, with only the public keys, its images picked by asset id', async ({
    tx,
  }) => {
    const { author, space } = await seed(tx)
    const otherOwner = await insertUser(tx)
    const article = await insertArticle(tx, author.id, space.id, {
      slug: 'on-engines',
      title: 'On engines',
      excerpt: 'An excerpt',
      wordCount: 450,
      body: [{ type: 'p', children: [{ text: 'first' }] }],
    })
    const [cover, inBody, notReady, theirs] = [
      await insertAsset(tx, author.id, { postId: article.id, ...ready('i/cover.png') }),
      await insertAsset(tx, author.id, { postId: article.id, ...ready('i/body.png') }),
      await insertAsset(tx, author.id, { postId: article.id }),
      await insertAsset(tx, otherOwner.id, { ...ready('i/theirs.png') }),
    ]
    await tx.execute(
      // The body and cover are set after the assets exist, in one statement.
      sql`update posts set cover_asset_id = ${cover.id}, body = ${JSON.stringify([
        { type: 'p', children: [{ text: 'first' }] },
        {
          type: 'img',
          assetId: inBody.id,
          url: 'https://evil.example.test/x.png',
          children: [{ text: '' }],
        },
        { type: 'img', assetId: notReady.id, children: [{ text: '' }] },
        { type: 'img', assetId: theirs.id, children: [{ text: '' }] },
      ])}::jsonb where id = ${article.id}`,
    )

    const caller = await callerFor(tx, null)
    const post = await caller.post.get({ username: 'ada', segment: 'on-engines' })

    expect(Object.keys(post).sort()).toEqual(POST_KEYS)
    expect(post).toMatchObject({
      id: article.id,
      type: 'article',
      slug: 'on-engines',
      title: 'On engines',
      readingMinutes: 2,
      space: { name: 'Engines' },
      tags: [],
      author: { username: 'ada', names: { name: 'Ada Lovelace' } },
      cover: { url: 'https://images.test/i/cover.png', width: 800, height: 600 },
      media: [],
    })
    expect(post.body).toEqual({
      status: 'ok',
      truncated: false,
      nodes: [
        { type: 'p', children: [{ text: 'first' }] },
        {
          type: 'img',
          children: [{ text: '' }],
          images: [
            {
              status: 'ready',
              url: 'https://images.test/i/body.png',
              width: 800,
              height: 600,
              animated: false,
            },
            { status: 'missing' },
            { status: 'missing' },
          ],
        },
      ],
    })
  })

  test('a short post by its id, in either case; it has no read time', async ({ tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id, { wordCount: 3 })
    const caller = await callerFor(tx, null)

    for (const segment of [post.id, post.id.toLowerCase()]) {
      expect(await caller.post.get({ username: 'ada', segment })).toMatchObject({
        id: post.id,
        type: 'post',
        slug: null,
        readingMinutes: null,
        space: null,
      })
    }
  })

  test('an article is also found by its id', async ({ tx }) => {
    const { author, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, { slug: 'by-id' })
    const caller = await callerFor(tx, null)
    expect(await caller.post.get({ username: 'ada', segment: article.id })).toMatchObject({
      slug: 'by-id',
    })
  })

  test('with no storage configured, every image is unavailable', async ({ tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id)
    const asset = await insertAsset(tx, author.id, { postId: post.id, ...ready('i/a.png') })
    await tx.execute(
      sql`update posts set media = ${`{${asset.id}}`}::varchar(26)[], body = ${JSON.stringify([
        { type: 'img', assetId: asset.id, children: [{ text: '' }] },
      ])}::jsonb, cover_asset_id = ${asset.id} where id = ${post.id}`,
    )

    const withStorage = await callerFor(tx, null)
    const read = await withStorage.post.get({ username: 'ada', segment: post.id })
    expect(read.cover).toMatchObject({ url: 'https://images.test/i/a.png' })

    const noStorage = await callerFor(tx, null, unconfiguredStorage)
    const plain = await noStorage.post.get({ username: 'ada', segment: post.id })
    expect(plain.cover).toBeNull()
    expect(plain.media).toEqual([])
    expect(plain.body).toMatchObject({ nodes: [{ type: 'img', images: [{ status: 'missing' }] }] })
  })

  test("the tags come in the author's order, not by name", async ({ tx }) => {
    const { author, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, { slug: 'tagged' })
    const [zebra, apple, mango] = await insertTags(tx, [
      { name: 'zebra' },
      { name: 'apple' },
      { name: 'mango' },
    ])
    if (!zebra || !apple || !mango) throw new Error('expected three tags')
    await tx.insert(PostTagModel.table).values([
      { postId: article.id, tagId: zebra.id, position: 0 },
      { postId: article.id, tagId: apple.id, position: 2 },
      { postId: article.id, tagId: mango.id, position: 1 },
    ])

    const caller = await callerFor(tx, null)
    expect((await caller.post.get({ username: 'ada', segment: 'tagged' })).tags).toEqual([
      'zebra',
      'mango',
      'apple',
    ])
  })

  test('a pending or refused image of the post is unavailable, even with a key and a size', async ({
    tx,
  }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id)
    const [pending, refused] = [
      await insertAsset(tx, author.id, {
        postId: post.id,
        ...ready('i/pending.png'),
        status: 'pending',
      }),
      await insertAsset(tx, author.id, {
        postId: post.id,
        ...ready('i/refused.png'),
        status: 'refused',
        refusalReason: 'asset-too-large',
      }),
    ]
    const image = (assetId: string) => ({ type: 'img', assetId, children: [{ text: '' }] })
    await tx.execute(
      sql`update posts set media = ${`{${pending.id},${refused.id}}`}::varchar(26)[], body = ${JSON.stringify(
        [image(pending.id), image(refused.id)],
      )}::jsonb, cover_asset_id = ${pending.id} where id = ${post.id}`,
    )

    const caller = await callerFor(tx, null)
    const read = await caller.post.get({ username: 'ada', segment: post.id })
    expect(read.cover).toBeNull()
    expect(read.media).toEqual([])
    expect(read.body).toMatchObject({
      nodes: [{ type: 'img', images: [{ status: 'missing' }, { status: 'missing' }] }],
    })
  })

  test('a list straight inside a list, 3,000 deep, answers 200 with the nesting cut', async ({
    tx,
  }) => {
    const { author } = await seed(tx)
    let node: unknown = { type: 'li', children: [{ type: 'lic', children: [{ text: 'bottom' }] }] }
    for (let i = 0; i < 3_000; i++) node = { type: 'ul', children: [node] }
    // Written straight to the row: the save API's depth limit would refuse it.
    const post = await insertPost(tx, author.id, { body: [node] as never })

    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('post.get', { username: 'ada', segment: post.id }), {
        db: tx,
        session: null,
      }),
    )
    expect(read.status).toBe(200)
    expect(read.text).toContain('bottom')
  })
})

describe('post.get applies the read rule', () => {
  test.for([
    { name: 'deleted', overrides: { deletedAt: new Date() } },
    { name: 'published in the future', overrides: { publishedAt: new Date('2999-01-01') } },
  ])('a post $name is post-not-found, for its author too', async ({ overrides }, { tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id, overrides)
    for (const viewer of [null, author]) {
      const caller = await callerFor(tx, viewer)
      await expect(caller.post.get({ username: 'ada', segment: post.id })).rejects.toMatchObject({
        code: 'NOT_FOUND',
        cause: { reason: 'post-not-found' },
      })
    }
  })

  test("another author's post under this username is post-not-found", async ({ tx }) => {
    const { stranger, space } = await seed(tx)
    const theirs = await insertArticle(tx, stranger.id, space.id, { slug: 'theirs' })
    const caller = await callerFor(tx, null)
    for (const segment of ['theirs', theirs.id]) {
      await expect(caller.post.get({ username: 'ada', segment })).rejects.toMatchObject({
        code: 'NOT_FOUND',
        cause: { reason: 'post-not-found' },
      })
    }
  })

  test('members-only: the author reads it; anyone else gets FORBIDDEN by slug and by id', async ({
    tx,
  }) => {
    const { author, stranger, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, {
      slug: 'backstage',
      visibility: 'space',
    })

    const own = await callerFor(tx, author)
    expect(await own.post.get({ username: 'ada', segment: 'backstage' })).toMatchObject({
      visibility: 'space',
    })

    for (const viewer of [stranger, null]) {
      const caller = await callerFor(tx, viewer)
      for (const segment of ['backstage', article.id]) {
        await expect(caller.post.get({ username: 'ada', segment })).rejects.toMatchObject({
          code: 'FORBIDDEN',
          cause: { reason: 'post-members-only' },
        })
      }
    }
  })

  test('a deleted account is user-not-found on user.getByUsername and on post.get', async ({
    tx,
  }) => {
    const author = await insertUser(tx, { username: 'gone', deletedAt: new Date() })
    const post = await insertPost(tx, author.id)
    const caller = await callerFor(tx, null)

    await expect(caller.post.get({ username: 'gone', segment: post.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      cause: { reason: 'user-not-found' },
    })
    // getByUsername is on apiProcedure, which needs the request: over HTTP.
    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('user.getByUsername', { username: 'gone' }), {
        db: tx,
        session: null,
      }),
    )
    expect(read.results[0]).toMatchObject({ ok: false, error: { reason: 'user-not-found' } })
  })

  test('the username is exact case on both routes', async ({ tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id)
    const caller = await callerFor(tx, null)

    await expect(caller.post.get({ username: 'Ada', segment: post.id })).rejects.toMatchObject({
      cause: { reason: 'user-not-found' },
    })
    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('user.getByUsername', { username: 'Ada' }), {
        db: tx,
        session: null,
      }),
    )
    expect(read.results[0]).toMatchObject({ ok: false, error: { reason: 'user-not-found' } })
  })
})

describe('post.get answers any address without a 500 (D1)', () => {
  test('the author is checked before the segment: nobody with a bad segment is user-not-found', async ({
    tx,
  }) => {
    const caller = await callerFor(tx, null)
    for (const segment of ['a'.repeat(5_000), 'bad\u0000', '']) {
      await expect(caller.post.get({ username: 'nobody', segment })).rejects.toMatchObject({
        cause: { reason: 'user-not-found' },
      })
    }
  })

  const huge = 'a'.repeat(5_000)

  test.for([
    { name: 'a 5,000-character username', username: huge },
    { name: 'a username holding NUL', username: 'ada\u0000' },
    { name: 'an undecoded escape in the username', username: 'ada%E0%A4%A' },
    { name: 'an @ before the username', username: '@ada' },
  ])('$name is user-not-found, and reaches no database', async ({ username }, { tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id)
    const watch = counted(tx)
    const caller = await callerFor(watch.db, null)
    const before = watch.statements()

    await expect(caller.post.get({ username, segment: post.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      cause: { reason: 'user-not-found' },
    })
    expect(watch.statements()).toBe(before)
  })

  test.for([
    { name: 'a 5,000-character segment', segment: huge },
    { name: 'a segment holding NUL', segment: 'on-engines\u0000' },
    { name: 'an undecoded escape in the segment', segment: 'on%E0%A4%A' },
    { name: 'an empty segment', segment: '' },
    { name: 'a 27-character id', segment: `${'0'.repeat(27)}` },
  ])('$name is post-not-found after the author lookup', async ({ segment }, { tx }) => {
    await seed(tx)
    const caller = await callerFor(tx, null)
    await expect(caller.post.get({ username: 'ada', segment })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      cause: { reason: 'post-not-found' },
    })
  })
})

describe('a reserved path is never looked up as a username', () => {
  async function profileLookup(db: DatabaseSession, username: string) {
    return readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('user.getByUsername', { username }), { db, session: null }),
    )
  }

  test.for(['bookmarks', 'Settings', 'REWARDS', 'notifications'])(
    '%s makes no query on either route',
    async (username, { tx }) => {
      const watch = counted(tx)
      const caller = await callerFor(watch.db, null)
      const before = watch.statements()

      await expect(caller.post.get({ username, segment: 'anything' })).rejects.toMatchObject({
        cause: { reason: 'user-not-found' },
      })
      const read = await profileLookup(watch.db, username)
      expect(read.results[0]).toMatchObject({ ok: false, error: { reason: 'user-not-found' } })
      expect(watch.statements()).toBe(before)
    },
  )

  test('an unreserved unknown name makes exactly one query on each route', async ({ tx }) => {
    const watch = counted(tx)
    const caller = await callerFor(watch.db, null)

    let before = watch.statements()
    await expect(caller.post.get({ username: 'nobodyhere', segment: 'x' })).rejects.toMatchObject({
      cause: { reason: 'user-not-found' },
    })
    expect(watch.statements() - before).toBe(1)

    before = watch.statements()
    await profileLookup(watch.db, 'nobodyhere')
    expect(watch.statements() - before).toBe(1)
  })
})

describe('post.get over HTTP', () => {
  /** Every argument of every log call and console write, as text that shows hidden fields too. */
  function captureLogs() {
    const log = getLogger()
    const spies = [
      vi.spyOn(log, 'debug'),
      vi.spyOn(log, 'info'),
      vi.spyOn(log, 'warn'),
      vi.spyOn(log, 'error'),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
    ]
    onTestFinished(() => {
      for (const spy of spies) spy.mockRestore()
    })
    return () =>
      spies
        .flatMap((spy) => spy.mock.calls as unknown[][])
        .map((args) => inspect(args, { depth: Infinity, showHidden: true }))
        .join('\n')
  }

  test('a refusal says FORBIDDEN with its reason; neither the answer nor a log holds the post', async ({
    tx,
  }) => {
    const { author, space } = await seed(tx)
    await insertArticle(tx, author.id, space.id, {
      slug: 'backstage',
      visibility: 'space',
      title: MARK.title,
      excerpt: MARK.excerpt,
      body: [{ type: 'p', children: [{ text: MARK.body }] }],
      bodyText: MARK.body,
    })
    const logs = captureLogs()

    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('post.get', { username: 'ada', segment: 'backstage' }), {
        db: tx,
        session: null,
      }),
    )

    expect(read.status).toBe(403)
    expect(read.results[0]).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN', reason: 'post-members-only' },
    })
    for (const mark of Object.values(MARK)) {
      expect(read.text).not.toContain(mark)
      expect(logs()).not.toContain(mark)
    }
    expect(read.text).not.toContain('backstage"')
  })

  test('a failed read logs nothing the author wrote', async ({ tx }) => {
    const { author, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, {
      slug: 'fails',
      title: MARK.title,
      excerpt: MARK.excerpt,
      body: [{ type: 'p', children: [{ text: MARK.body }] }],
      bodyText: MARK.body,
    })
    const logs = captureLogs()
    // The tag read fails after the post was read: the database refuses it.
    vi.spyOn(PostTagRepository.prototype, 'tagNamesOf').mockRejectedValue(
      Object.assign(new Error(`relation failed near ${MARK.title}`), { detail: MARK.body }),
    )

    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('post.get', { username: 'ada', segment: article.slug }), {
        db: tx,
        session: null,
      }),
    )

    expect(read.status).toBe(500)
    for (const mark of Object.values(MARK)) {
      expect(read.text).not.toContain(mark)
      expect(logs()).not.toContain(mark)
    }
  })
})
