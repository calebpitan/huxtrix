import * as t from 'drizzle-orm/pg-core'
import { InferSelectModel, getTableName, sql } from 'drizzle-orm'

import { AssetModel } from '../asset/model'
import { DataStructureProxy, model } from '../base'
import {
  MEDIA_LIMIT,
  PostType,
  SAVE_ID_MAX_LENGTH,
  SUBTITLE_MAX_LENGTH,
  TAG_LIMIT,
  TITLE_MAX_LENGTH,
  Visibility,
  sqlList,
} from '../limits'
import { PostModel } from '../post/model'
import { SpaceModel } from '../space/model'
import { UserModel } from '../user/model'

const NAME = 'drafts'

/** One node of a body: an editor block, kept as the editor wrote it. */
export type BodyNode = Record<string, unknown>

export type DraftDict = InferSelectModel<typeof drafts>

/**
 * Work in progress. Every content column has a default, because a draft may be empty. The id is
 * generated in the browser, so a draft has a URL before its first save.
 *
 * Only `author_id` and `cover_asset_id` are indexed. A save rewrites the row every few seconds;
 * when no indexed column changes, Postgres can update it in place on its page (a heap-only update).
 * The table's fillfactor is 90 (migration `0008_drafts_fillfactor`), which leaves room for that.
 * The cover index serves the foreign key when an asset is deleted; a save that changes the cover
 * is not heap-only, which is rare.
 */
export const drafts = model(
  NAME,
  {
    authorId: model.id().notNull(),
    type: t
      .text({ enum: [PostType.post, PostType.article] })
      .notNull()
      .default(PostType.article),
    title: t.text().notNull().default(''),
    subtitle: t.text().notNull().default(''),
    body: t
      .jsonb()
      .$type<BodyNode[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    bodyFormat: t.integer().notNull().default(1),
    spaceId: model.id(),
    coverAssetId: model.id(),
    /** Normalized tag slugs, in the author's order. Not linked to `tags` until publish. */
    tags: t
      .text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The short post's gallery: asset ids, in order. */
    media: t
      .varchar({ length: 26 })
      .array()
      .notNull()
      .default(sql`'{}'::varchar(26)[]`),
    visibility: t
      .text({ enum: [Visibility.everyone, Visibility.space] })
      .notNull()
      .default(Visibility.everyone),
    rewardsEnabled: t.boolean().notNull().default(true),
    /** Decides conflicts: 1 at the first save, plus one at every save. */
    revision: t.integer().notNull().default(1),
    /** The id of the last save applied, so a retried save is recognised. */
    lastSaveId: t.text(),
    /** Reserved for editing a published post. Always null for now. */
    postId: model.id(),
  },
  (s): t.PgTableExtraConfigValue[] => [
    t.index(model.ix(NAME, s.authorId)).on(s.authorId),
    t
      .index(model.ix(NAME, s.coverAssetId))
      .on(s.coverAssetId)
      .where(sql`${s.coverAssetId} IS NOT NULL`),
    t.check(
      model.ck(NAME, 'type'),
      sql`${s.type} IN (${sql.raw(sqlList(Object.values(PostType)))})`,
    ),
    t.check(
      model.ck(NAME, 'visibility'),
      sql`${s.visibility} IN (${sql.raw(sqlList(Object.values(Visibility)))})`,
    ),
    t.check(
      model.ck(NAME, 'title_length'),
      sql`char_length(${s.title}) <= ${sql.raw(String(TITLE_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'subtitle_length'),
      sql`char_length(${s.subtitle}) <= ${sql.raw(String(SUBTITLE_MAX_LENGTH))}`,
    ),
    t.check(model.ck(NAME, 'body_format'), sql`${s.bodyFormat} >= 1`),
    t.check(
      model.ck(NAME, 'tags'),
      sql`cardinality(${s.tags}) <= ${sql.raw(String(TAG_LIMIT))} AND array_position(${s.tags}, NULL) IS NULL`,
    ),
    t.check(
      model.ck(NAME, 'media'),
      sql`cardinality(${s.media}) <= ${sql.raw(String(MEDIA_LIMIT))} AND array_position(${s.media}, NULL) IS NULL`,
    ),
    t.check(model.ck(NAME, 'revision'), sql`${s.revision} >= 1`),
    t.check(
      model.ck(NAME, 'last_save_id_length'),
      sql`char_length(${s.lastSaveId}) <= ${sql.raw(String(SAVE_ID_MAX_LENGTH))}`,
    ),
    t
      .foreignKey({
        columns: [s.authorId],
        foreignColumns: [UserModel.table.id],
        name: model.fk(NAME, getTableName(UserModel.table), s.authorId),
      })
      .onDelete('restrict'),
    t
      .foreignKey({
        columns: [s.spaceId],
        foreignColumns: [SpaceModel.table.id],
        name: model.fk(NAME, getTableName(SpaceModel.table), s.spaceId),
      })
      .onDelete('restrict'),
    t
      .foreignKey({
        columns: [s.coverAssetId],
        foreignColumns: [AssetModel.table.id],
        name: model.fk(NAME, getTableName(AssetModel.table), s.coverAssetId),
      })
      .onDelete('set null'),
    t
      .foreignKey({
        columns: [s.postId],
        foreignColumns: [PostModel.table.id],
        name: model.fk(NAME, getTableName(PostModel.table), s.postId),
      })
      .onDelete('set null'),
  ],
)

export class DraftModel extends DataStructureProxy<DraftDict>() {
  public static readonly table = drafts

  static new(data: DraftDict) {
    return new DraftModel(data)
  }

  toStruct() {
    return this.__data__
  }

  toJSON() {
    return this.__data__
  }
}
