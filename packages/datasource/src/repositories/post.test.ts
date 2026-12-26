import { describe, expect, onTestFinished, vi } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { constraintViolation } from '../errors'
import { PostModel, PostTagModel, ulid } from '../schema'
import {
  insertArticle,
  insertPost,
  insertSpace,
  insertTag,
  insertTags,
  insertUser,
} from '../testing'
import { PostRepository } from './post'
import { PostTagRepository } from './postTag'

describe('PostRepository', () => {
  test('create writes a post with a fresh id and publish time', async ({ tx }) => {
    const user = await insertUser(tx)
    const draftId = ulid()

    const post = await new PostRepository(tx).create({
      authorId: user.id,
      draftId,
      type: 'post',
      body: [{ type: 'p', children: [{ text: 'Hi' }] }],
      bodyFormat: 1,
      bodyText: 'Hi',
    })

    expect(post).toMatchObject({ authorId: user.id, draftId, type: 'post', slug: null })
    expect(post.publishedAt).toBeInstanceOf(Date)
  })

  test('a refused create names its constraint for the caller to map', async ({ tx }) => {
    const user = await insertUser(tx)
    const error = await tx
      .transaction((sp) =>
        new PostRepository(sp).create({
          authorId: user.id,
          draftId: ulid(),
          type: 'article',
          title: '',
          slug: 'x',
          spaceId: null,
          body: [],
          bodyFormat: 1,
          bodyText: '',
        }),
      )
      .catch((reason: unknown) => reason)

    expect(constraintViolation(error)).toEqual({
      code: '23514',
      constraint: 'ck_posts_article_has_space',
    })
    expect(constraintViolation(new Error('plain'))).toBeUndefined()
  })

  test('finds an article by author and slug, a post by id, and a post by its draft', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const other = await insertUser(tx)
    const space = await insertSpace(tx)
    const article = await insertArticle(tx, user.id, space.id, { slug: 'my-article-ab12' })
    const short = await insertPost(tx, user.id)
    const repo = new PostRepository(tx)

    expect((await repo.findByAuthorSlug(user.id, 'my-article-ab12'))?.id).toBe(article.id)
    expect(await repo.findByAuthorSlug(other.id, 'my-article-ab12')).toBeUndefined()
    expect((await repo.find(short.id))?.id).toBe(short.id)
    expect((await repo.findByDraftId(user.id, short.draftId))?.id).toBe(short.id)
    expect(await repo.findByDraftId(other.id, short.draftId)).toBeUndefined()
  })

  test('reads skip an unpublished post, but a retried publish still finds it by draft', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id, { deletedAt: new Date('2026-12-01T00:00:00Z') })
    const repo = new PostRepository(tx)

    expect(await repo.find(post.id)).toBeUndefined()
    expect((await repo.findByDraftId(user.id, post.draftId))?.id).toBe(post.id)
  })

  test('findByAuthorSlug skips an unpublished article', async ({ tx }) => {
    const user = await insertUser(tx)
    const space = await insertSpace(tx)
    await insertArticle(tx, user.id, space.id, {
      slug: 'gone-ab12',
      deletedAt: new Date('2026-12-01T00:00:00Z'),
    })

    expect(await new PostRepository(tx).findByAuthorSlug(user.id, 'gone-ab12')).toBeUndefined()
  })
})

describe('PostTagRepository', () => {
  test('keeps the tags in the order given, and replaces them', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const [a, b, c] = [await insertTag(tx), await insertTag(tx), await insertTag(tx)]
    const repo = new PostTagRepository(tx)

    await repo.replaceForPost(post.id, [c.id, a.id, b.id])
    expect(await repo.tagIdsOf(post.id)).toEqual([c.id, a.id, b.id])

    await repo.replaceForPost(post.id, [b.id])
    expect(await repo.tagIdsOf(post.id)).toEqual([b.id])

    await repo.replaceForPost(post.id, [])
    expect(await repo.tagIdsOf(post.id)).toEqual([])
  })

  test('tagIdsOf reads in position order, not in the order the rows were stored', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const [a, b, c] = [await insertTag(tx), await insertTag(tx), await insertTag(tx)]
    // Stored in reverse position order, in one statement.
    await tx.insert(PostTagModel.table).values([
      { postId: post.id, tagId: c.id, position: 2 },
      { postId: post.id, tagId: b.id, position: 1 },
      { postId: post.id, tagId: a.id, position: 0 },
    ])

    expect(await new PostTagRepository(tx).tagIdsOf(post.id)).toEqual([a.id, b.id, c.id])
  })

  test('refuses a sixth tag', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const ids: string[] = []
    for (let i = 0; i < 6; i++) ids.push((await insertTag(tx)).id)

    const error = await tx
      .transaction((sp) => new PostTagRepository(sp).replaceForPost(post.id, ids))
      .catch((reason: unknown) => reason)

    expect(constraintViolation(error)?.constraint).toBe('ck_post_tags_position')
    const [left] = await tx.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM post_tags WHERE post_id = ${post.id}`,
    )
    expect(left?.n).toBe(0)
  })
})

describe('PostRepository.findPublished, the read rule (#77)', () => {
  const FUTURE = new Date('2999-01-01T00:00:00.000Z')

  async function seed(tx: Parameters<typeof insertUser>[0]) {
    const [author, stranger] = [await insertUser(tx), await insertUser(tx)]
    const space = await insertSpace(tx, { name: 'Maths' })
    return { author, stranger, space }
  }

  test('an article by slug and a post by id, with the space name, as everyone sees them', async ({
    tx,
  }) => {
    const { author, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, { slug: 'on-engines' })
    const post = await insertPost(tx, author.id)
    const repo = new PostRepository(tx)

    const bySlug = await repo.findPublished(author.id, { slug: 'on-engines' }, null)
    expect(bySlug).toMatchObject({
      verdict: 'readable',
      post: { id: article.id, slug: 'on-engines', spaceName: 'Maths' },
    })
    const byId = await repo.findPublished(author.id, { id: post.id }, null)
    expect(byId).toMatchObject({ verdict: 'readable', post: { id: post.id, spaceName: null } })
  })

  test('the row holds no draft id, body text or rewards flag', async ({ tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id)
    const read = await new PostRepository(tx).findPublished(author.id, { id: post.id }, null)
    if (read.verdict !== 'readable') throw new Error('expected a readable post')
    expect(Object.keys(read.post)).not.toEqual(
      expect.arrayContaining(['draftId', 'bodyText', 'rewardsEnabled', 'deletedAt']),
    )
    for (const key of ['draftId', 'bodyText', 'rewardsEnabled', 'deletedAt', 'mayRead']) {
      expect(read.post).not.toHaveProperty(key)
    }
  })

  test.for([
    { name: 'deleted', overrides: { deletedAt: new Date() } },
    { name: 'published in the future', overrides: { publishedAt: FUTURE } },
  ])('a post $name is not found, for its author too', async ({ overrides }, { tx }) => {
    const { author } = await seed(tx)
    const post = await insertPost(tx, author.id, overrides)
    const repo = new PostRepository(tx)
    expect(await repo.findPublished(author.id, { id: post.id }, null)).toEqual({
      verdict: 'not-found',
    })
    expect(await repo.findPublished(author.id, { id: post.id }, author.id)).toEqual({
      verdict: 'not-found',
    })
  })

  test("another author's post under this author is not found", async ({ tx }) => {
    const { author, stranger, space } = await seed(tx)
    const theirs = await insertArticle(tx, stranger.id, space.id, { slug: 'theirs' })
    const repo = new PostRepository(tx)
    expect(await repo.findPublished(author.id, { slug: 'theirs' }, null)).toEqual({
      verdict: 'not-found',
    })
    expect(await repo.findPublished(author.id, { id: theirs.id }, null)).toEqual({
      verdict: 'not-found',
    })
  })

  test('members-only: the author reads it; a stranger and a signed-out viewer get only the verdict', async ({
    tx,
  }) => {
    const { author, stranger, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, {
      slug: 'backstage',
      visibility: 'space',
    })
    const repo = new PostRepository(tx)

    expect(await repo.findPublished(author.id, { slug: 'backstage' }, author.id)).toMatchObject({
      verdict: 'readable',
      post: { id: article.id, visibility: 'space' },
    })
    // By slug and by id alike: the refusal comes before any address is resolved to a row.
    for (const address of [{ slug: 'backstage' }, { id: article.id }]) {
      expect(await repo.findPublished(author.id, address, stranger.id)).toEqual({
        verdict: 'members-only',
      })
      expect(await repo.findPublished(author.id, address, null)).toEqual({
        verdict: 'members-only',
      })
    }
  })

  test('a refused read never fetches the body', async ({ tx }) => {
    const { author, stranger, space } = await seed(tx)
    const article = await insertArticle(tx, author.id, space.id, {
      slug: 'backstage',
      visibility: 'space',
      body: [{ type: 'p', children: [{ text: 'MARK-BODY' }] }],
    })
    // Keep the body expression of the read's statement, then run it for the same viewer.
    let fields: Record<string, unknown> = {}
    const watched = new Proxy(tx, {
      get(target, prop, receiver): unknown {
        const value: unknown = Reflect.get(target, prop, receiver)
        if (prop !== 'select' || typeof value !== 'function') return value
        return (selection: Record<string, unknown>) => {
          fields = selection
          return (value as (s: unknown) => unknown).call(target, selection)
        }
      },
    })
    await new PostRepository(watched).findPublished(author.id, { slug: 'backstage' }, stranger.id)

    const [row] = await tx
      .select({ body: fields.body as ReturnType<typeof sql> })
      .from(PostModel.table)
      .where(sql`${PostModel.table.id} = ${article.id}`)
    expect(row).toEqual({ body: null })
  })

  test('a post whose space is deleted is still readable, with its space name', async ({ tx }) => {
    const { author } = await seed(tx)
    const space = await insertSpace(tx, { name: 'Gone', deletedAt: new Date() })
    await insertArticle(tx, author.id, space.id, { slug: 'kept' })
    expect(
      await new PostRepository(tx).findPublished(author.id, { slug: 'kept' }, null),
    ).toMatchObject({ verdict: 'readable', post: { spaceName: 'Gone' } })
  })
})

describe('PostTagRepository.tagNamesOf', () => {
  test("gives the names in the author's order", async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const [a, b] = await insertTags(tx, [{ name: 'alpha' }, { name: 'beta' }])
    if (!a || !b) throw new Error('expected two tags')
    await tx.insert(PostTagModel.table).values([
      { postId: post.id, tagId: a.id, position: 1 },
      { postId: post.id, tagId: b.id, position: 0 },
    ])

    expect(await new PostTagRepository(tx).tagNamesOf(post.id)).toEqual(['beta', 'alpha'])
  })

  test('leaves out a tag the site removed, and gives it back once restored', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const [kept, removed] = await insertTags(tx, [{ name: 'kept' }, { name: 'removed' }])
    if (!kept || !removed) throw new Error('expected two tags')
    await tx.insert(PostTagModel.table).values([
      { postId: post.id, tagId: removed.id, position: 0 },
      { postId: post.id, tagId: kept.id, position: 1 },
    ])
    const repository = new PostTagRepository(tx)

    await tx.execute(sql`UPDATE tags SET deleted_at = now() WHERE id = ${removed.id}`)
    expect(await repository.tagNamesOf(post.id)).toEqual(['kept'])
    // The link stays: restoring the tag shows it again, in its place.
    await tx.execute(sql`UPDATE tags SET deleted_at = NULL WHERE id = ${removed.id}`)
    expect(await repository.tagNamesOf(post.id)).toEqual(['removed', 'kept'])
  })
})

describe('PostRepository.findPublished, a segment that is both a slug and an id', () => {
  test('finds the post by id when no article has that slug, and the article when one does', async ({
    tx,
  }) => {
    const author = await insertUser(tx)
    const space = await insertSpace(tx)
    const post = await insertPost(tx, author.id)
    const repo = new PostRepository(tx)
    const segment = post.id.toLowerCase()

    expect(await repo.findPublished(author.id, { slug: segment, id: post.id }, null)).toMatchObject(
      { verdict: 'readable', post: { id: post.id } },
    )

    const article = await insertArticle(tx, author.id, space.id, { slug: segment })
    expect(await repo.findPublished(author.id, { slug: segment, id: post.id }, null)).toMatchObject(
      { verdict: 'readable', post: { id: article.id } },
    )
  })
})

describe('PostRepository.findPublished, the database decides by its own clock', () => {
  const DAY = 24 * 60 * 60 * 1000
  const YEAR = 365 * DAY

  /** Moves the app's clock only (`Date`); the database keeps its own. */
  function appClockAt(time: number) {
    vi.useFakeTimers({ toFake: ['Date'], now: time })
    onTestFinished(() => {
      vi.useRealTimers()
    })
  }

  test('a post due tomorrow by the database is not found, while the app thinks a year has passed', async ({
    tx,
  }) => {
    const author = await insertUser(tx)
    const post = await insertPost(tx, author.id, { publishedAt: new Date(Date.now() + DAY) })
    appClockAt(Date.now() + YEAR)

    expect(await new PostRepository(tx).findPublished(author.id, { id: post.id }, null)).toEqual({
      verdict: 'not-found',
    })
  })

  test('a post published yesterday by the database is found, while the app thinks it is a year ago', async ({
    tx,
  }) => {
    const author = await insertUser(tx)
    const post = await insertPost(tx, author.id, { publishedAt: new Date(Date.now() - DAY) })
    appClockAt(Date.now() - YEAR)

    expect(
      await new PostRepository(tx).findPublished(author.id, { id: post.id }, null),
    ).toMatchObject({ verdict: 'readable', post: { id: post.id } })
  })
})

describe('PostRepository.createUnlessSlugTaken', () => {
  const article = (authorId: string, spaceId: string, slug: string) => ({
    authorId,
    draftId: ulid(),
    type: 'article' as const,
    title: 'A title',
    slug,
    spaceId,
    body: [{ type: 'p', children: [{ text: 'Hi' }] }],
    bodyFormat: 1,
    bodyText: 'Hi',
  })

  test("writes the post, and yields with nothing written on the author's taken slug", async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const space = await insertSpace(tx)
    const repo = new PostRepository(tx)

    const first = await repo.createUnlessSlugTaken(article(user.id, space.id, 'taken-00000000'))
    expect(first).toMatchObject({ authorId: user.id, slug: 'taken-00000000' })

    const second = article(user.id, space.id, 'taken-00000000')
    expect(await repo.createUnlessSlugTaken(second)).toBeUndefined()
    expect(await repo.findByDraftId(user.id, second.draftId)).toBeUndefined()

    const other = await insertUser(tx)
    expect(
      await repo.createUnlessSlugTaken(article(other.id, space.id, 'taken-00000000')),
    ).toMatchObject({ authorId: other.id })
  })

  test('a short post has no slug and never yields', async ({ tx }) => {
    const user = await insertUser(tx)
    const repo = new PostRepository(tx)
    const post = () => ({
      authorId: user.id,
      draftId: ulid(),
      type: 'post' as const,
      body: [{ type: 'p', children: [{ text: 'Hi' }] }],
      bodyFormat: 1,
      bodyText: 'Hi',
    })

    expect(await repo.createUnlessSlugTaken(post())).toMatchObject({ slug: null })
    expect(await repo.createUnlessSlugTaken(post())).toMatchObject({ slug: null })
  })

  test('any other refusal raises: a second post for the same draft', async ({ tx }) => {
    const user = await insertUser(tx)
    const space = await insertSpace(tx)
    const first = article(user.id, space.id, 'one-00000000')
    await new PostRepository(tx).createUnlessSlugTaken(first)

    const error = await tx
      .transaction((sp) =>
        new PostRepository(sp).createUnlessSlugTaken({
          ...article(user.id, space.id, 'two-00000000'),
          draftId: first.draftId,
        }),
      )
      .catch((reason: unknown) => reason)

    expect(constraintViolation(error)).toEqual({ code: '23505', constraint: 'uq_posts_draft_id' })
  })

  test('the conflict names the partial index, by its columns and its predicate', ({ tx }) => {
    const { sql: text } = new PostRepository(tx)
      .createUnlessSlugTakenQuery(article(ulid(), ulid(), 'x-00000000'))
      .toSQL()
    expect(text.slice(text.indexOf('on conflict'))).toBe(
      'on conflict ("author_id","slug") where "posts"."slug" IS NOT NULL do nothing',
    )
  })
})
