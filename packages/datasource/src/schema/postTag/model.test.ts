import { describe, expect } from 'vitest'

import { test } from '../../../test/database'
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  UNIQUE_VIOLATION,
  expectRefused,
} from '../../../test/errors'
import { sql } from '../../drizzle'
import { insertPost, insertTag, insertUser } from '../../testing'
import { TAG_LIMIT } from '../limits'
import { PostTagModel } from './model'

describe('post_tags', () => {
  test(`caps a post at ${TAG_LIMIT} tags`, async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    for (let position = 0; position < TAG_LIMIT; position++) {
      const tag = await insertTag(tx)
      await tx.insert(PostTagModel.table).values({ postId: post.id, tagId: tag.id, position })
    }

    const extra = await insertTag(tx)
    await expectRefused(
      tx.transaction((sp) =>
        sp
          .insert(PostTagModel.table)
          .values({ postId: post.id, tagId: extra.id, position: TAG_LIMIT }),
      ),
      CHECK_VIOLATION,
      'ck_post_tags_position',
    )
  })

  test('refuses a tag twice on one post, and two tags at one position', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const tag = await insertTag(tx)
    const other = await insertTag(tx)
    await tx.insert(PostTagModel.table).values({ postId: post.id, tagId: tag.id, position: 0 })

    await expectRefused(
      tx.transaction((sp) =>
        sp.insert(PostTagModel.table).values({ postId: post.id, tagId: tag.id, position: 1 }),
      ),
      UNIQUE_VIOLATION,
      'pk_post_tags',
    )
    await expectRefused(
      tx.transaction((sp) =>
        sp.insert(PostTagModel.table).values({ postId: post.id, tagId: other.id, position: 0 }),
      ),
      UNIQUE_VIOLATION,
      'uq_post_tags_post_id_position',
    )
  })

  test('a tag a post carries cannot be removed', async ({ tx }) => {
    const user = await insertUser(tx)
    const post = await insertPost(tx, user.id)
    const tag = await insertTag(tx)
    await tx.insert(PostTagModel.table).values({ postId: post.id, tagId: tag.id, position: 0 })

    await expectRefused(
      tx.transaction((sp) => sp.execute(sql`DELETE FROM tags WHERE id = ${tag.id}`)),
      FOREIGN_KEY_VIOLATION,
      'fk_post_tags_tag_id_tags',
    )
    expect(tag.id).toBeTruthy()
  })
})
