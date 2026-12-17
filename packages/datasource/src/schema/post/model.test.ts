import { describe, expect } from 'vitest'

import { test } from '../../../test/database'
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  UNIQUE_VIOLATION,
  expectRefused,
} from '../../../test/errors'
import { sql } from '../../drizzle'
import {
  insertArticle,
  insertAsset,
  insertPost,
  insertSpace,
  insertTag,
  insertUser,
} from '../../testing'
import type { DatabaseSession } from '../../type'
import { EXCERPT_MAX_LENGTH, MEDIA_LIMIT, SLUG_MAX_LENGTH } from '../limits'
import { PostTagModel } from '../postTag/model'

async function setup(tx: DatabaseSession) {
  const user = await insertUser(tx)
  const space = await insertSpace(tx)
  return { user, space }
}

describe('posts', () => {
  test('accepts a short post without a space', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    expect(post).toMatchObject({ type: 'post', spaceId: null, slug: null, visibility: 'everyone' })
  })

  test('accepts an article in a seeded space', async ({ tx }) => {
    const user = await insertUser(tx)
    const [tech] = await tx.execute<{ id: string }>(sql`SELECT id FROM spaces WHERE slug = 'tech'`)
    if (!tech) throw new Error('the seeded space tech is missing')

    const article = await insertArticle(tx, user.id, tech.id)
    expect(article.spaceId).toBe(tech.id)
  })

  test.for(['', '   ', ' \t\n'])('refuses an article whose title is %j', async (title, { tx }) => {
    const { user, space } = await setup(tx)
    await expectRefused(
      tx.transaction((sp) => insertArticle(sp, user.id, space.id, { title })),
      CHECK_VIOLATION,
      'ck_posts_article_has_title',
    )
  })

  test('accepts a title of only no-break spaces: the database checks ASCII whitespace only', async ({
    tx,
  }) => {
    const { user, space } = await setup(tx)
    const article = await insertArticle(tx, user.id, space.id, { title: '  ' })
    expect(article.title).toBe('  ')
  })

  test('refuses an article without a space', async ({ tx }) => {
    const user = await insertUser(tx)
    await expectRefused(
      tx.transaction((sp) => insertPost(sp, user.id, { type: 'article', title: 'T', slug: 'a-b' })),
      CHECK_VIOLATION,
      'ck_posts_article_has_space',
    )
  })

  test('refuses a post only space members can see, without a space', async ({ tx }) => {
    const user = await insertUser(tx)
    await expectRefused(
      tx.transaction((sp) => insertPost(sp, user.id, { visibility: 'space' })),
      CHECK_VIOLATION,
      'ck_posts_space_visibility_has_space',
    )
  })

  test.for(['', ' \n\t '])(
    'refuses a short post with body text %j and no images',
    async (bodyText, { tx }) => {
      const user = await insertUser(tx)
      await expectRefused(
        tx.transaction((sp) => insertPost(sp, user.id, { bodyText })),
        CHECK_VIOLATION,
        'ck_posts_post_body_or_media',
      )
    },
  )

  test('accepts a short post of images without text', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id, {
      bodyText: '',
      media: ['01KCZ0000000000000000ASSET'],
    })
    expect(post.media).toEqual(['01KCZ0000000000000000ASSET'])
  })

  test('accepts an article with a title, a space, and an empty body: that rule is the publish step’s', async ({
    tx,
  }) => {
    const { user, space } = await setup(tx)
    const article = await insertArticle(tx, user.id, space.id, { body: [], bodyText: '' })
    expect(article.bodyText).toBe('')
  })

  test('refuses an article without a slug and a short post with one', async ({ tx }) => {
    const { user, space } = await setup(tx)
    await expectRefused(
      tx.transaction((sp) => insertArticle(sp, user.id, space.id, { slug: null })),
      CHECK_VIOLATION,
      'ck_posts_slug_for_article',
    )
    await expectRefused(
      tx.transaction((sp) => insertPost(sp, user.id, { slug: 'a-slug' })),
      CHECK_VIOLATION,
      'ck_posts_slug_for_article',
    )
  })

  test.for(['Upper', 'two words', 'a--b', '-a', 'café', 'x'.repeat(SLUG_MAX_LENGTH + 1)])(
    'refuses the slug %j',
    async (slug, { tx }) => {
      const { user, space } = await setup(tx)
      await expectRefused(
        tx.transaction((sp) => insertArticle(sp, user.id, space.id, { slug })),
        CHECK_VIOLATION,
        'ck_posts_slug_format',
      )
    },
  )

  test.for([
    ['ck_posts_media', { media: Array.from({ length: MEDIA_LIMIT + 1 }, (_, i) => `a${i}`) }],
    ['ck_posts_excerpt_length', { excerpt: 'x'.repeat(EXCERPT_MAX_LENGTH + 1) }],
    ['ck_posts_word_count', { wordCount: -1 }],
    ['ck_posts_type', { type: 'video' as 'post' }],
  ] as const)('refuses by %s', async ([constraint, overrides], { tx }) => {
    const user = await insertUser(tx)
    await expectRefused(
      tx.transaction((sp) => insertPost(sp, user.id, overrides)),
      CHECK_VIOLATION,
      constraint,
    )
  })

  test('refuses a second post for one draft', async ({ tx }) => {
    const user = await insertUser(tx)
    const first = await insertPost(tx, user.id)
    await expectRefused(
      tx.transaction((sp) => insertPost(sp, user.id, { draftId: first.draftId })),
      UNIQUE_VIOLATION,
      'uq_posts_draft_id',
    )
  })

  test('refuses a slug one author already uses; another author may use it', async ({ tx }) => {
    const { user, space } = await setup(tx)
    const other = await insertUser(tx)
    await insertArticle(tx, user.id, space.id, { slug: 'my-post-ab12' })

    await expectRefused(
      tx.transaction((sp) => insertArticle(sp, user.id, space.id, { slug: 'my-post-ab12' })),
      UNIQUE_VIOLATION,
      'uq_posts_author_id_slug',
    )
    const theirs = await insertArticle(tx, other.id, space.id, { slug: 'my-post-ab12' })
    expect(theirs.slug).toBe('my-post-ab12')
  })

  test('two short posts by one author both have no slug', async ({ tx }) => {
    const user = await insertUser(tx)
    await insertPost(tx, user.id)
    const second = await insertPost(tx, user.id)
    expect(second.slug).toBeNull()
  })

  test('a space a post uses cannot be removed', async ({ tx }) => {
    const { user, space } = await setup(tx)
    await insertArticle(tx, user.id, space.id)
    await expectRefused(
      tx.transaction((sp) => sp.execute(sql`DELETE FROM spaces WHERE id = ${space.id}`)),
      FOREIGN_KEY_VIOLATION,
      'fk_posts_space_id_spaces',
    )
  })

  test('a published cover cannot be removed', async ({ tx }) => {
    const user = await insertUser(tx)
    const asset = await insertAsset(tx, user.id)
    await insertPost(tx, user.id, { coverAssetId: asset.id })
    await expectRefused(
      tx.transaction((sp) => sp.execute(sql`DELETE FROM assets WHERE id = ${asset.id}`)),
      FOREIGN_KEY_VIOLATION,
      'fk_posts_cover_asset_id_assets',
    )
  })

  test('removing a post removes its tag links and detaches its assets', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const tag = await insertTag(tx)
    const asset = await insertAsset(tx, user.id, { postId: post.id })
    await tx.insert(PostTagModel.table).values({ postId: post.id, tagId: tag.id, position: 0 })

    await tx.execute(sql`DELETE FROM posts WHERE id = ${post.id}`)

    const [links] = await tx.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM post_tags WHERE post_id = ${post.id}`,
    )
    const [detached] = await tx.execute<{ post_id: string | null }>(
      sql`SELECT post_id FROM assets WHERE id = ${asset.id}`,
    )
    expect(links?.n).toBe(0)
    expect(detached?.post_id).toBeNull()
  })
})
