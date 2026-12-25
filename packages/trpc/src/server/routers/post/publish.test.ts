import { isGeneratedSlugShape } from '@hux/content'
import {
  AssetRepository,
  DraftRepository,
  PostRepository,
  PostTagRepository,
  sql,
  ulid,
} from '@hux/datasource'
import {
  insertAsset,
  insertDraft,
  insertPost,
  insertSpace,
  insertTag,
  insertUser,
} from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'
import { captureLogs } from '@hux/testing/logs'

import { describe, expect, vi } from 'vitest'

import { test } from '../../../../test/database'
import {
  articleDraft,
  callerFor,
  countRows,
  img,
  p,
  readyImage,
  readyImages,
  refused,
  shortPostDraft,
  t,
} from '../../../../test/publish'
import {
  draftSave,
  fetchTRPC,
  readTRPCResponse,
  testSession,
  trpcBatchRequest,
} from '../../../testing'

// Rollback mode: every test runs in a transaction that is rolled back, and the call runs in a
// savepoint inside it. A refused publish rolls its savepoint back, so what the test reads after
// is what publish left.

const publishOf = (draftId: string, revision = 1) => ({ draftId, revision })

describe('post.publish: an article', () => {
  test('lands as a post holding what the draft held, and the draft is gone', async ({ tx }) => {
    const { user, space, draft } = await articleDraft(tx, {
      title: '  Größe und Maße  ',
      subtitle: ' The subtitle ',
      tags: ['Go', 'zpublish-new', 'GO'],
      visibility: 'space',
      rewardsEnabled: false,
    })
    const known = await insertTag(tx, { slug: 'go' })
    const cover = await readyImage(tx, user.id, draft.id)
    const inBody = await readyImage(tx, user.id, draft.id)
    const body = [
      { type: 'h1', id: 'h', children: [t('Heading')] },
      { type: 'p', id: 'a', children: [t('One two '), t('three', { bold: true })] },
      img(inBody.id),
    ]
    await tx.execute(
      sql`UPDATE drafts SET body = ${JSON.stringify(body)}::jsonb, cover_asset_id = ${cover.id} WHERE id = ${draft.id}`,
    )
    const caller = await callerFor(tx, user)

    const answer = await caller.post.publish(publishOf(draft.id))

    expect(answer).toEqual({
      status: 'published',
      post: {
        id: expect.any(String) as unknown,
        type: 'article',
        slug: expect.any(String) as unknown,
      },
      username: user.username,
    })
    expect(answer.post.id).not.toBe(draft.id)
    expect(answer.post.slug).toMatch(/^grosse-und-masse-[0-9a-hjkmnp-tv-z]{8}$/)
    expect(isGeneratedSlugShape(answer.post.slug!)).toBe(true)

    const post = await new PostRepository(tx).find(answer.post.id)
    expect(post).toMatchObject({
      authorId: user.id,
      draftId: draft.id,
      type: 'article',
      title: 'Größe und Maße',
      subtitle: 'The subtitle',
      body,
      bodyFormat: 1,
      bodyText: 'Heading One two three',
      excerpt: 'The subtitle',
      wordCount: 3 + 2 + 4,
      spaceId: space.id,
      coverAssetId: cover.id,
      media: [],
      visibility: 'space',
      rewardsEnabled: false,
    })
    const [stored] = await tx.execute<{ same: boolean }>(
      sql`SELECT (p.body = ${JSON.stringify(body)}::jsonb) AS same FROM posts p WHERE p.id = ${answer.post.id}`,
    )
    expect(stored?.same).toBe(true)

    const tagRows = await tx.execute<{ slug: string; id: string }>(sql`
      SELECT t.slug, t.id FROM post_tags pt JOIN tags t ON t.id = pt.tag_id
      WHERE pt.post_id = ${answer.post.id} ORDER BY pt.position`)
    expect(tagRows.map((row) => row.slug)).toEqual(['go', 'zpublish-new'])
    expect(tagRows[0]?.id).toBe(known.id)

    const attached = await tx.execute<{ id: string }>(
      sql`SELECT id FROM assets WHERE post_id = ${answer.post.id} ORDER BY id`,
    )
    expect(attached.map((row) => row.id).sort()).toEqual([cover.id, inBody.id].sort())

    expect(await new DraftRepository(tx).findOwned(draft.id, user.id)).toBeUndefined()
    expect(await caller.draft.get({ id: draft.id })).toEqual({
      status: 'published',
      post: answer.post,
    })
    expect((await caller.draft.list()).map((item) => item.id)).not.toContain(draft.id)
  })

  test('an article with no subtitle takes its first paragraph as the excerpt', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, {
      subtitle: '',
      body: [{ type: 'h2', children: [t('Head')] }, p(t('First  words.')), p(t('Second.'))],
    })
    const answer = await (await callerFor(tx, user)).post.publish(publishOf(draft.id))
    expect(await new PostRepository(tx).find(answer.post.id)).toMatchObject({
      excerpt: 'First words.',
    })
  })

  test('a title with nothing a slug keeps gets the base post', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, { title: '日本語のタイトル' })
    const answer = await (await callerFor(tx, user)).post.publish(publishOf(draft.id))
    expect(answer.post.slug).toMatch(/^post-[0-9a-hjkmnp-tv-z]{8}$/)
  })

  test('a taken slug draws one new suffix', async ({ tx }) => {
    const { user, space, draft } = await articleDraft(tx, { title: 'Same title' })
    await insertPost(tx, user.id, {
      type: 'article',
      title: 'Same title',
      slug: 'same-title-00000000',
      spaceId: space.id,
    })
    const zeros = vi
      .spyOn(crypto, 'getRandomValues')
      .mockImplementationOnce(<T extends ArrayBufferView | null>(array: T) => array)

    const answer = await (await callerFor(tx, user)).post.publish(publishOf(draft.id))

    expect(zeros).toHaveBeenCalled()
    zeros.mockRestore()
    expect(answer.post.slug).toMatch(/^same-title-[0-9a-hjkmnp-tv-z]{8}$/)
    expect(answer.post.slug).not.toBe('same-title-00000000')
  })

  test('two taken slugs in a row are a server fault, and nothing is written', async ({ tx }) => {
    const { user, space, draft } = await articleDraft(tx, { title: 'Same title' })
    await insertPost(tx, user.id, {
      type: 'article',
      title: 'Same title',
      slug: 'same-title-00000000',
      spaceId: space.id,
    })
    const zeros = vi
      .spyOn(crypto, 'getRandomValues')
      .mockImplementation(<T extends ArrayBufferView | null>(array: T) => array)

    const answer = await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))
    zeros.mockRestore()

    expect(answer.code).toBe('INTERNAL_SERVER_ERROR')
    expect(await countRows(tx, 'posts', sql`draft_id = ${draft.id}`)).toBe(0)
    expect(await new DraftRepository(tx).findOwned(draft.id, user.id)).toBeDefined()
  })
})

describe('post.publish: a short post', () => {
  test('stores its text and gallery, and none of what the composer does not show', async ({
    tx,
  }) => {
    const { user, draft } = await shortPostDraft(tx, {
      title: 'Left over',
      subtitle: 'Also left over',
      tags: ['leftover'],
      body: [p(t('Only '), { type: 'a', url: 'https://example.test', children: [t('this')] })],
    })
    const leftoverCover = await readyImage(tx, user.id, draft.id)
    const gallery = await readyImage(tx, user.id, draft.id)
    await tx.execute(sql`
      UPDATE drafts SET cover_asset_id = ${leftoverCover.id}, media = ARRAY[${gallery.id}]::varchar(26)[]
      WHERE id = ${draft.id}`)

    const answer = await (await callerFor(tx, user)).post.publish(publishOf(draft.id))

    expect(answer).toMatchObject({ status: 'published', post: { type: 'post', slug: null } })
    expect(await new PostRepository(tx).find(answer.post.id)).toMatchObject({
      type: 'post',
      title: '',
      subtitle: '',
      slug: null,
      coverAssetId: null,
      media: [gallery.id],
      bodyText: 'Only this',
      excerpt: 'Only this',
      wordCount: 2,
      spaceId: null,
      visibility: 'everyone',
    })
    expect(await countRows(tx, 'post_tags', sql`post_id = ${answer.post.id}`)).toBe(0)
    const assets = new AssetRepository(tx)
    expect(await assets.readyForPost(answer.post.id, user.id, 10)).toEqual([
      expect.objectContaining({ id: gallery.id }),
    ])
  })

  test('outside a space it is for everyone, whatever the draft said; in one it keeps its choice', async ({
    tx,
  }) => {
    const space = await insertSpace(tx)
    const inside = await shortPostDraft(tx, { spaceId: space.id, visibility: 'space' })
    const answer = await (await callerFor(tx, inside.user)).post.publish(publishOf(inside.draft.id))
    expect(await new PostRepository(tx).find(answer.post.id)).toMatchObject({
      spaceId: space.id,
      visibility: 'space',
    })

    // A draft may say members only with no space chosen; there are no members to keep it for.
    const outside = await shortPostDraft(tx, { spaceId: null, visibility: 'space' })
    const free = await (await callerFor(tx, outside.user)).post.publish(publishOf(outside.draft.id))
    expect(await new PostRepository(tx).find(free.post.id)).toMatchObject({
      spaceId: null,
      visibility: 'everyone',
    })
  })

  test('with only images and no text, it publishes', async ({ tx }) => {
    const { user, draft } = await shortPostDraft(tx, { body: [] })
    const gallery = await readyImage(tx, user.id, draft.id)
    await tx.execute(
      sql`UPDATE drafts SET media = ARRAY[${gallery.id}]::varchar(26)[] WHERE id = ${draft.id}`,
    )
    const answer = await (await callerFor(tx, user)).post.publish(publishOf(draft.id))
    expect(answer.status).toBe('published')
  })

  test.for<[string, string, string | null]>([
    [
      '280 characters with an emoji and a flag',
      `${'a'.repeat(278)}👨\u200D👩\u200D👧\u200D👦🇳🇬`,
      null,
    ],
    ['281 characters', 'a'.repeat(281), 'post-too-long'],
  ])('%s', async ([, text, reason], { tx }) => {
    const { user, draft } = await shortPostDraft(tx, { body: [p(t(text))] })
    const call = (await callerFor(tx, user)).post.publish(publishOf(draft.id))
    if (reason === null) {
      expect((await call).status).toBe('published')
      return
    }
    expect((await refused(call)).problems).toEqual([{ field: 'body', reason }])
  })
})

describe('post.publish: one post, whatever is pressed or retried', () => {
  test('a retry answers the same post, and writes nothing more', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx)
    const caller = await callerFor(tx, user)
    const first = await caller.post.publish(publishOf(draft.id))

    expect(await caller.post.publish(publishOf(draft.id))).toEqual(first)
    expect(await caller.post.publish(publishOf(draft.id, 7))).toEqual(first)
    expect(await countRows(tx, 'posts', sql`draft_id = ${draft.id}`)).toBe(1)
  })

  test('a retry that finds the post deleted is draft-not-found', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx)
    const caller = await callerFor(tx, user)
    const first = await caller.post.publish(publishOf(draft.id))
    await tx.execute(sql`UPDATE posts SET deleted_at = now() WHERE id = ${first.post.id}`)

    expect(await refused(caller.post.publish(publishOf(draft.id)))).toEqual({
      code: 'NOT_FOUND',
      reason: 'draft-not-found',
      problems: undefined,
    })
  })

  test('an older revision is publish-conflict, and nothing is written', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, { revision: 3 })
    const caller = await callerFor(tx, user)

    expect(await refused(caller.post.publish(publishOf(draft.id, 2)))).toMatchObject({
      code: 'CONFLICT',
      reason: 'publish-conflict',
    })
    expect(await refused(caller.post.publish(publishOf(draft.id, 4)))).toMatchObject({
      reason: 'publish-conflict',
    })
    expect(await countRows(tx, 'posts', sql`draft_id = ${draft.id}`)).toBe(0)
    expect(await new DraftRepository(tx).findOwned(draft.id, user.id)).toMatchObject({
      revision: 3,
    })
  })

  test('another author learns nothing: their answer equals the answer for a free id', async ({
    tx,
  }) => {
    const { user, draft } = await articleDraft(tx)
    const other = await insertUser(tx)
    const stranger = await callerFor(tx, other)
    const forFree = await refused(stranger.post.publish(publishOf(ulid())))

    expect(await refused(stranger.post.publish(publishOf(draft.id)))).toEqual(forFree)
    await (await callerFor(tx, user)).post.publish(publishOf(draft.id))
    expect(await refused(stranger.post.publish(publishOf(draft.id)))).toEqual(forFree)
    expect(forFree).toEqual({ code: 'NOT_FOUND', reason: 'draft-not-found', problems: undefined })
  })

  test('after publish, a stale tab’s save answers draft-published, and no draft comes back', async ({
    tx,
  }) => {
    const { user, draft } = await articleDraft(tx)
    const caller = await callerFor(tx, user)
    await caller.post.publish(publishOf(draft.id))

    for (const baseRevision of [0, 1]) {
      expect(
        await refused(
          caller.draft.save(draftSave(draft.id, { baseRevision, changes: { title: 'x' } })),
        ),
      ).toMatchObject({ code: 'NOT_FOUND', reason: 'draft-published' })
    }
    expect(await countRows(tx, 'drafts', sql`id = ${draft.id}`)).toBe(0)
  })
})

describe('post.publish: every problem at once, beside its field', () => {
  test('an empty article with no space: title, space and body, in that order', async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id, { type: 'article', title: ' \u00A0 ' })
    const caller = await callerFor(tx, user)

    expect(await refused(caller.post.publish(publishOf(draft.id)))).toEqual({
      code: 'UNPROCESSABLE_CONTENT',
      reason: 'post-not-publishable',
      problems: [
        { field: 'title', reason: 'title-missing' },
        { field: 'space', reason: 'space-missing' },
        { field: 'body', reason: 'body-empty' },
      ],
    })
    expect(await new DraftRepository(tx).findOwned(draft.id, user.id)).toMatchObject({
      revision: 1,
    })
  })

  test('an author with no username', async ({ tx }) => {
    const { draft, user } = await articleDraft(tx)
    await tx.execute(sql`UPDATE users SET username = NULL WHERE id = ${user.id}`)
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'author', reason: 'author-no-username' }])
  })

  test('a space that was deleted', async ({ tx }) => {
    const { draft, user, space } = await articleDraft(tx)
    await tx.execute(sql`UPDATE spaces SET deleted_at = now() WHERE id = ${space.id}`)
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'space', reason: 'space-not-found' }])
  })

  test('a short post in a space that was deleted', async ({ tx }) => {
    const space = await insertSpace(tx, { deletedAt: new Date() })
    const { draft, user } = await shortPostDraft(tx, { spaceId: space.id })
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'space', reason: 'space-not-found' }])
  })

  test.for([
    ['a zero-width space', '\u200B'],
    ['a Hangul filler', '\u3164'],
    ['a soft hyphen and a no-break space', '\u00AD\u00A0'],
    ['a Braille blank', '\u2800'],
  ])('a title of %s is no title', async ([, title], { tx }) => {
    const { draft, user } = await articleDraft(tx, { title })
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'title', reason: 'title-missing' }])
  })

  test('a tag the site removed: it publishes, is linked, and the post reads without it', async ({
    tx,
  }) => {
    const removed = await insertTag(tx, {
      slug: 'zremoved',
      name: 'zremoved',
      deletedAt: new Date(),
    })
    const { draft, user } = await articleDraft(tx, { tags: ['zremoved', 'zkept'] })
    // A name the profile lookup reads: the fixture's default is longer than a username may be.
    await tx.execute(sql`UPDATE users SET username = 'tagreader' WHERE id = ${user.id}`)

    const answer = await (await callerFor(tx, user)).post.publish(publishOf(draft.id))

    const linked = await tx.execute<{ tag_id: string }>(
      sql`SELECT tag_id FROM post_tags WHERE post_id = ${answer.post.id} ORDER BY position`,
    )
    expect(linked[0]?.tag_id).toBe(removed.id)
    expect(linked).toHaveLength(2)
    expect(await new PostTagRepository(tx).tagNamesOf(answer.post.id)).toEqual(['zkept'])
    const read = await (
      await callerFor(tx, user)
    ).post.get({
      username: answer.username,
      segment: answer.post.slug ?? answer.post.id,
    })
    expect(read).toMatchObject({ tags: ['zkept'] })
  })

  test('more than 5 tags once normalized, repeats counted once', async ({ tx }) => {
    // The draft's own check caps the tags at 5; publish checks again, so the rule holds without it.
    await tx.execute(sql`ALTER TABLE drafts DROP CONSTRAINT ck_drafts_tags`)
    const fine = await articleDraft(tx, { tags: ['a', 'b', 'c', 'd', 'e', 'A', '#b', ' '] })
    expect(
      (await (await callerFor(tx, fine.user)).post.publish(publishOf(fine.draft.id))).status,
    ).toBe('published')
    const many = await articleDraft(tx, { tags: ['a', 'b', 'c', 'd', 'e', 'f'] })
    expect(
      (await refused((await callerFor(tx, many.user)).post.publish(publishOf(many.draft.id))))
        .problems,
    ).toEqual([{ field: 'tags', reason: 'tags-too-many' }])
  })

  test('the cover: pending is uploading; refused, another author’s or another draft’s is not usable', async ({
    tx,
  }) => {
    const { user, draft } = await articleDraft(tx)
    const other = await insertUser(tx)
    const otherDraft = await insertDraft(tx, user.id)
    const covers = {
      pending: await insertAsset(tx, user.id, { draftId: draft.id }),
      refused: await insertAsset(tx, user.id, {
        draftId: draft.id,
        status: 'refused',
        refusalReason: 'asset-too-large',
      }),
      theirs: await readyImage(tx, other.id, null),
      elsewhere: await readyImage(tx, user.id, otherDraft.id),
    }
    const expected = {
      pending: 'image-uploading',
      refused: 'image-not-usable',
      theirs: 'image-not-usable',
      elsewhere: 'image-not-usable',
    }
    const caller = await callerFor(tx, user)
    for (const [name, asset] of Object.entries(covers)) {
      await tx.execute(sql`UPDATE drafts SET cover_asset_id = ${asset.id} WHERE id = ${draft.id}`)
      expect((await refused(caller.post.publish(publishOf(draft.id)))).problems, name).toEqual([
        { field: 'cover', reason: expected[name as keyof typeof expected] },
      ])
    }
  })

  test('a body image that is not the author’s, or not there, and one still uploading', async ({
    tx,
  }) => {
    const { user, draft } = await articleDraft(tx)
    const other = await insertUser(tx)
    const theirs = await readyImage(tx, other.id, null)
    const pending = await insertAsset(tx, user.id, { draftId: draft.id })
    const body = [p(t('x')), img(theirs.id), img(ulid()), img(pending.id)]
    await tx.execute(
      sql`UPDATE drafts SET body = ${JSON.stringify(body)}::jsonb WHERE id = ${draft.id}`,
    )

    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([
      { field: 'body', reason: 'image-not-usable' },
      { field: 'body', reason: 'image-not-usable' },
      { field: 'body', reason: 'image-uploading' },
    ])
  })

  test('an article still holding gallery images', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx)
    const gallery = await readyImage(tx, user.id, draft.id)
    await tx.execute(
      sql`UPDATE drafts SET media = ARRAY[${gallery.id}]::varchar(26)[] WHERE id = ${draft.id}`,
    )
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'media', reason: 'article-has-gallery' }])
  })

  test('a short post with exactly 10 gallery images publishes', async ({ tx }) => {
    const { user, draft } = await shortPostDraft(tx)
    const ids = await readyImages(tx, user.id, draft.id, 10)
    await tx.execute(
      sql`UPDATE drafts SET media = ${`{${ids.join(',')}}`}::varchar(26)[] WHERE id = ${draft.id}`,
    )
    expect((await (await callerFor(tx, user)).post.publish(publishOf(draft.id))).status).toBe(
      'published',
    )
  })

  test('a short post with more than 10 gallery images', async ({ tx }) => {
    await tx.execute(sql`ALTER TABLE drafts DROP CONSTRAINT ck_drafts_media`)
    const { user, draft } = await shortPostDraft(tx)
    const ids: string[] = []
    for (let i = 0; i < 11; i++) ids.push((await readyImage(tx, user.id, draft.id)).id)
    await tx.execute(
      sql`UPDATE drafts SET media = ${`{${ids.join(',')}}`}::varchar(26)[] WHERE id = ${draft.id}`,
    )
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'media', reason: 'media-too-many' }])
  })

  test('exactly 200 images in all publishes', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx)
    const [cover, ...inBody] = await readyImages(tx, user.id, draft.id, 200)
    const body = [p(t('x')), ...inBody.map((id) => img(id))]
    await tx.execute(
      sql`UPDATE drafts SET body = ${JSON.stringify(body)}::jsonb, cover_asset_id = ${cover ?? null} WHERE id = ${draft.id}`,
    )
    expect((await (await callerFor(tx, user)).post.publish(publishOf(draft.id))).status).toBe(
      'published',
    )
  })

  test('more than 200 images in all', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx)
    const values = Array.from({ length: 201 }, () => ({
      id: ulid(),
      ownerId: user.id,
      draftId: draft.id,
      status: 'ready' as const,
      key: `i/${ulid()}.png`,
      width: 4,
      height: 3,
      contentType: 'image/png' as const,
      byteSize: 1,
    }))
    await tx.execute(sql`
      INSERT INTO assets (id, owner_id, draft_id, status, key, width, height, content_type, byte_size)
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb) AS v(
        id text, "ownerId" text, "draftId" text, status text, key text, width int, height int,
        "contentType" text, "byteSize" int)`)
    const body = [p(t('x')), ...values.map((value) => img(value.id))]
    await tx.execute(
      sql`UPDATE drafts SET body = ${JSON.stringify(body)}::jsonb WHERE id = ${draft.id}`,
    )
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'body', reason: 'body-too-many-images' }])
  })

  test('the body’s own problems, with the block they name', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, {
      body: [
        p(t('x')),
        { type: 'toggle', children: [t('hidden')] },
        p({ type: 'a', url: 'javascript:alert(1)', children: [t('l')] }),
        p(t('y', { suggestion: true })),
      ],
    })
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([
      { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
      { field: 'body', reason: 'body-link-invalid' },
      { field: 'body', reason: 'body-has-suggestions' },
    ])
  })

  test('a body format this server does not know is unreadable', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, { bodyFormat: 2 })
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'body', reason: 'body-unreadable' }])
  })

  test('a short post holding more than the composer shows', async ({ tx }) => {
    const { user, draft } = await shortPostDraft(tx, { body: [p(t('one')), p(t('two'))] })
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'body', reason: 'post-body-not-short' }])
  })

  test('a short post with no text and no images', async ({ tx }) => {
    const { user, draft } = await shortPostDraft(tx, { body: [p(t('  '))] })
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([{ field: 'body', reason: 'body-empty' }])
  })
})

describe('post.publish: the order of problems', () => {
  // The fields in `PUBLISH_FIELDS` order. Within the gallery its count, then its images; within
  // the body its nodes' problems, then its images', then the image budget.
  test('an article with a problem in every field, by the caller and on the wire', async ({
    tx,
  }) => {
    await tx.execute(sql`ALTER TABLE drafts DROP CONSTRAINT ck_drafts_tags`)
    const space = await insertSpace(tx, { deletedAt: new Date() })
    const { user, draft } = await articleDraft(tx, {
      title: '',
      spaceId: space.id,
      tags: ['a', 'b', 'c', 'd', 'e', 'f'],
    })
    await tx.execute(sql`UPDATE users SET username = NULL WHERE id = ${user.id}`)
    const cover = await insertAsset(tx, user.id, { draftId: draft.id })
    const [gallery] = await readyImages(tx, user.id, draft.id, 1)
    const missing = Array.from({ length: 200 }, () => ulid())
    const body = [
      p(t('x')),
      { type: 'toggle', children: [t('x')] },
      ...missing.map((id) => img(id)),
    ]
    await tx.execute(sql`
      UPDATE drafts SET body = ${JSON.stringify(body)}::jsonb, cover_asset_id = ${cover.id},
        media = ARRAY[${gallery ?? ''}]::varchar(26)[]
      WHERE id = ${draft.id}`)

    const caller = (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id))))
      .problems
    const read = await fetchTRPC(
      trpcBatchRequest([{ path: 'post.publish', input: publishOf(draft.id) }]),
      { db: tx, session: testSession(user) },
    ).then(readTRPCResponse)

    const head = [
      { field: 'author', reason: 'author-no-username' },
      { field: 'title', reason: 'title-missing' },
      { field: 'space', reason: 'space-not-found' },
      { field: 'tags', reason: 'tags-too-many' },
      { field: 'cover', reason: 'image-uploading' },
      { field: 'media', reason: 'article-has-gallery' },
      { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
    ]
    const tail = [{ field: 'body', reason: 'body-too-many-images' }]
    expect(caller).toEqual([
      ...head,
      ...missing.map(() => ({ field: 'body', reason: 'image-not-usable' })),
      ...tail,
    ])
    expect(read.results).toMatchObject([
      {
        ok: false,
        error: { problems: [...head, { field: 'body', reason: 'image-not-usable' }, ...tail] },
      },
    ])
  })

  test('a short post: the space, the gallery count, its images, then the body', async ({ tx }) => {
    await tx.execute(sql`ALTER TABLE drafts DROP CONSTRAINT ck_drafts_media`)
    const space = await insertSpace(tx, { deletedAt: new Date() })
    const { user, draft } = await shortPostDraft(tx, {
      spaceId: space.id,
      body: [p(t('x'.repeat(281)))],
    })
    const pending = await insertAsset(tx, user.id, { draftId: draft.id })
    const ready = await readyImages(tx, user.id, draft.id, 9)
    const media = [pending.id, ulid(), ...ready]
    await tx.execute(
      sql`UPDATE drafts SET media = ${`{${media.join(',')}}`}::varchar(26)[] WHERE id = ${draft.id}`,
    )
    expect(
      (await refused((await callerFor(tx, user)).post.publish(publishOf(draft.id)))).problems,
    ).toEqual([
      { field: 'space', reason: 'space-not-found' },
      { field: 'media', reason: 'media-too-many' },
      { field: 'media', reason: 'image-uploading' },
      { field: 'media', reason: 'image-not-usable' },
      { field: 'body', reason: 'post-too-long' },
    ])
  })
})

describe('post.publish: the input', () => {
  test.for([
    { draftId: 'not-an-id', revision: 1 },
    { draftId: ulid(), revision: 0 },
    { draftId: ulid(), revision: 1, extra: true },
    // Past Postgres's int4: refused as input, never sent to the database.
    { draftId: ulid(), revision: 2 ** 31 },
    { draftId: ulid(), revision: Number.MAX_SAFE_INTEGER },
  ])('%j is a bad request, and writes no error line', async (input, { tx }) => {
    const user = await insertUser(tx)
    const logs = captureLogs(getLogger())
    expect((await refused((await callerFor(tx, user)).post.publish(input as never))).code).toBe(
      'BAD_REQUEST',
    )
    expect(logs.levels.error).not.toHaveBeenCalled()
  })
})
