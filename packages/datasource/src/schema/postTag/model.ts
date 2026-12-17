import * as t from 'drizzle-orm/pg-core'
import { InferSelectModel, getTableName, sql } from 'drizzle-orm'

import { DataStructureProxy, model } from '../base'
import { TAG_LIMIT } from '../limits'
import { PostModel } from '../post/model'
import { TagModel } from '../tag/model'

const NAME = 'post_tags'

export type PostTagDict = InferSelectModel<typeof postTags>

/**
 * The tags a post carries, in the author's order. A link has no id of its own: the pair is the key.
 * `position` runs from 0 and is unique per post, which caps a post at the tag limit.
 */
export const postTags = t.pgTable(
  NAME,
  {
    postId: model.id().notNull(),
    tagId: model.id().notNull(),
    position: t.smallint().notNull(),
  },
  (s): t.PgTableExtraConfigValue[] => [
    t.primaryKey({ name: model.pk(NAME), columns: [s.postId, s.tagId] }),
    t.uniqueIndex(model.uq(NAME, s.postId, s.position)).on(s.postId, s.position),
    t.check(
      model.ck(NAME, 'position'),
      sql`${s.position} >= 0 AND ${s.position} < ${sql.raw(String(TAG_LIMIT))}`,
    ),
    t
      .foreignKey({
        columns: [s.postId],
        foreignColumns: [PostModel.table.id],
        name: model.fk(NAME, getTableName(PostModel.table), s.postId),
      })
      .onDelete('cascade'),
    t
      .foreignKey({
        columns: [s.tagId],
        foreignColumns: [TagModel.table.id],
        name: model.fk(NAME, getTableName(TagModel.table), s.tagId),
      })
      .onDelete('restrict'),
  ],
)

export class PostTagModel extends DataStructureProxy<PostTagDict>() {
  public static readonly table = postTags

  toStruct() {
    return this.__data__
  }

  toJSON() {
    return this.__data__
  }
}
