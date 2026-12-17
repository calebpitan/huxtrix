import { eq } from 'drizzle-orm'
import { describe, expect } from 'vitest'

import { test } from '../../../test/database'
import { CHECK_VIOLATION, expectRefused, refusalCode } from '../../../test/errors'
import { FOREIGN_KEY_VIOLATION } from '../../../test/errors'
import { sql } from '../../drizzle'
import { insertAsset, insertDraft, insertPost, insertSpace, insertUser } from '../../testing'
import { MEDIA_LIMIT, SUBTITLE_MAX_LENGTH, TAG_LIMIT, TITLE_MAX_LENGTH } from '../limits'
import { type BodyNode, DraftModel } from './model'

const drafts = DraftModel.table

/** A list inside a blockquote, marks, a link, and numbers the way JSON writes them. */
const NESTED_BODY: BodyNode[] = [
  { type: 'h1', children: [{ text: 'Heading' }] },
  {
    type: 'blockquote',
    children: [
      {
        type: 'ul',
        children: [
          { type: 'li', children: [{ type: 'lic', children: [{ text: 'one', bold: true }] }] },
          {
            type: 'li',
            children: [
              {
                type: 'lic',
                children: [
                  { text: 'two ' },
                  { type: 'a', url: 'https://x.test', children: [{ text: 'link' }] },
                ],
              },
              {
                type: 'ul',
                children: [
                  { type: 'li', children: [{ type: 'lic', children: [{ text: 'nested' }] }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  { type: 'p', indent: 2, ratio: 0.5, children: [{ text: 'Ünïcödé 🙂', italic: true }] },
]

describe('drafts', () => {
  test('accepts a draft with only an id and an author, with the defaults of a new draft', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const [row] = await tx
      .insert(drafts)
      .values({ id: '01KCZ00000000000000000DRF1', authorId: user.id })
      .returning()

    expect(row).toMatchObject({
      id: '01KCZ00000000000000000DRF1',
      authorId: user.id,
      type: 'article',
      title: '',
      subtitle: '',
      body: [],
      bodyFormat: 1,
      spaceId: null,
      coverAssetId: null,
      tags: [],
      media: [],
      visibility: 'everyone',
      rewardsEnabled: true,
      revision: 1,
      lastSaveId: null,
      postId: null,
    })
  })

  test('reads back a body with nested blocks equal to what was written', async ({ tx }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id, { body: NESTED_BODY })

    const [row] = await tx.select().from(drafts).where(eq(drafts.id, draft.id))
    expect(row?.body).toEqual(NESTED_BODY)
  })

  test('refuses a NUL character in the body and in the title (the API strips it first)', async ({
    tx,
  }) => {
    const user = await insertUser(tx)

    expect(
      await refusalCode(
        tx.transaction((sp) => insertDraft(sp, user.id, { body: [{ text: 'a\u0000b' }] })),
      ),
    ).toBe('22P05')
    expect(
      await refusalCode(tx.transaction((sp) => insertDraft(sp, user.id, { title: 'a\u0000b' }))),
    ).toBe('22021')
  })

  test.for([
    ['ck_drafts_tags', { tags: Array.from({ length: TAG_LIMIT + 1 }, (_, i) => `t${i}`) }],
    ['ck_drafts_media', { media: Array.from({ length: MEDIA_LIMIT + 1 }, (_, i) => `a${i}`) }],
    ['ck_drafts_type', { type: 'video' as 'post' }],
    ['ck_drafts_visibility', { visibility: 'friends' as 'space' }],
    ['ck_drafts_title_length', { title: 'x'.repeat(TITLE_MAX_LENGTH + 1) }],
    ['ck_drafts_subtitle_length', { subtitle: 'x'.repeat(SUBTITLE_MAX_LENGTH + 1) }],
    ['ck_drafts_revision', { revision: 0 }],
    ['ck_drafts_body_format', { bodyFormat: 0 }],
    ['ck_drafts_last_save_id_length', { lastSaveId: 'x'.repeat(65) }],
  ] as const)('refuses by %s', async ([constraint, overrides], { tx }) => {
    const user = await insertUser(tx)
    await expectRefused(
      tx.transaction((sp) => insertDraft(sp, user.id, overrides)),
      CHECK_VIOLATION,
      constraint,
    )
  })

  test('refuses a null tag and a null media id', async ({ tx }) => {
    const user = await insertUser(tx)
    const insertRaw = (column: 'tags' | 'media') =>
      tx.transaction((sp) =>
        sp.execute(
          sql`INSERT INTO drafts (id, author_id, ${sql.identifier(column)}) VALUES (${'01KCZ00000000000000000DRF2'}, ${user.id}, ARRAY['a', NULL])`,
        ),
      )

    await expectRefused(insertRaw('tags'), CHECK_VIOLATION, 'ck_drafts_tags')
    await expectRefused(insertRaw('media'), CHECK_VIOLATION, 'ck_drafts_media')
  })

  test('refuses a media id longer than an id', async ({ tx }) => {
    const user = await insertUser(tx)
    expect(
      await refusalCode(
        tx.transaction((sp) => insertDraft(sp, user.id, { media: ['x'.repeat(27)] })),
      ),
    ).toBe('22001')
  })

  test('a save is a heap-only update, except one that changes the indexed cover', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)

    for (let revision = 2; revision <= 11; revision++) {
      await tx
        .update(drafts)
        .set({
          title: `Title ${revision}`,
          subtitle: 'sub',
          body: [{ type: 'p', children: [{ text: `v${revision}` }] }],
          bodyFormat: 1,
          type: 'post',
          tags: ['a'],
          media: [],
          visibility: 'everyone',
          rewardsEnabled: false,
          revision,
          lastSaveId: `save-${revision}`,
          updatedAt: sql`now()`,
        })
        .where(eq(drafts.id, draft.id))
    }

    const counts = async () => {
      const [row] = await tx.execute<{ updated: string; hot: string }>(sql`
        SELECT pg_stat_get_xact_tuples_updated('drafts'::regclass) AS updated,
               pg_stat_get_xact_tuples_hot_updated('drafts'::regclass) AS hot`)
      return { updated: Number(row?.updated), hot: Number(row?.hot) }
    }
    expect(await counts()).toEqual({ updated: 10, hot: 10 })

    // The cover is indexed (ix_drafts_cover_asset_id), so the save that changes it is not heap-only.
    const cover = await insertAsset(tx, user.id)
    await tx.update(drafts).set({ coverAssetId: cover.id }).where(eq(drafts.id, draft.id))

    expect(await counts()).toEqual({ updated: 11, hot: 10 })
  })

  test('a space a draft uses cannot be removed', async ({ tx }) => {
    const user = await insertUser(tx)
    const space = await insertSpace(tx)
    await insertDraft(tx, user.id, { spaceId: space.id })

    await expectRefused(
      tx.transaction((sp) => sp.execute(sql`DELETE FROM spaces WHERE id = ${space.id}`)),
      FOREIGN_KEY_VIOLATION,
      'fk_drafts_space_id_spaces',
    )
  })

  test("removing a post clears the draft's post_id", async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const draft = await insertDraft(tx, user.id, { postId: post.id })

    await tx.execute(sql`DELETE FROM posts WHERE id = ${post.id}`)

    const [row] = await tx.select().from(drafts).where(eq(drafts.id, draft.id))
    expect(row?.postId).toBeNull()
  })
})
