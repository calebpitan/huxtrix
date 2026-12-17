import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { constraintViolation } from '../errors'
import { PostTagModel, ulid } from '../schema'
import { insertArticle, insertPost, insertSpace, insertTag, insertUser } from '../testing'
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
