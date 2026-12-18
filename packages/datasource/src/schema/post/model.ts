import * as t from 'drizzle-orm/pg-core'
import { InferSelectModel, getTableName, sql } from 'drizzle-orm'

import { AssetModel } from '../asset/model'
import { DataStructureProxy, model } from '../base'
import type { BodyNode } from '../draft/model'
import {
  EXCERPT_MAX_LENGTH,
  MEDIA_LIMIT,
  PostType,
  SLUG_MAX_LENGTH,
  SLUG_PATTERN,
  SUBTITLE_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  Visibility,
  sqlList,
} from '../limits'
import { SpaceModel } from '../space/model'
import { UserModel } from '../user/model'

const NAME = 'posts'

export type PostDict = InferSelectModel<typeof posts>

/**
 * Published writing. Written once at publish, so its columns are required and checked. `deleted_at`
 * is kept for unpublishing later.
 *
 * Whitespace checks compare under `COLLATE "C"`, so they mean ASCII whitespace on every database,
 * whatever its locale. A title of only no-break spaces passes; the publish step trims it.
 */
export const posts = model(
  NAME,
  {
    authorId: model.id().notNull(),
    /**
     * The draft this was published from. Not a foreign key: publish deletes the draft in the
     * transaction that writes the post, and a retried publish finds the post by this value.
     */
    draftId: model.id().notNull(),
    type: t.text({ enum: [PostType.post, PostType.article] }).notNull(),
    title: t.text().notNull().default(''),
    subtitle: t.text().notNull().default(''),
    body: t.jsonb().$type<BodyNode[]>().notNull(),
    bodyFormat: t.integer().notNull(),
    /** The body as plain text, written at publish */
    bodyText: t.text().notNull(),
    excerpt: t.text().notNull().default(''),
    wordCount: t.integer().notNull().default(0),
    /** An article's URL segment, unique per author. A short post has none. */
    slug: t.text(),
    spaceId: model.id(),
    coverAssetId: model.id(),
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
    publishedAt: t.timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (s): t.PgTableExtraConfigValue[] => [
    t.uniqueIndex(model.uq(NAME, s.draftId)).on(s.draftId),
    t
      .index(model.ix(NAME, s.coverAssetId))
      .on(s.coverAssetId)
      .where(sql`${s.coverAssetId} IS NOT NULL`),
    t
      .uniqueIndex(model.uq(NAME, s.authorId, s.slug))
      .on(s.authorId, s.slug)
      .where(sql`${s.slug} IS NOT NULL`),
    t.check(
      model.ck(NAME, 'type'),
      sql`${s.type} IN (${sql.raw(sqlList(Object.values(PostType)))})`,
    ),
    t.check(
      model.ck(NAME, 'visibility'),
      sql`${s.visibility} IN (${sql.raw(sqlList(Object.values(Visibility)))})`,
    ),
    t.check(
      model.ck(NAME, 'article_has_title'),
      sql`${s.type} <> 'article' OR (${s.title} COLLATE "C") ~ '[^[:space:]]'`,
    ),
    t.check(
      model.ck(NAME, 'article_has_space'),
      sql`${s.type} <> 'article' OR ${s.spaceId} IS NOT NULL`,
    ),
    t.check(
      model.ck(NAME, 'space_visibility_has_space'),
      sql`${s.visibility} <> 'space' OR ${s.spaceId} IS NOT NULL`,
    ),
    // Short posts only: an article's images sit inside its body, where a check cannot see them.
    t.check(
      model.ck(NAME, 'post_body_or_media'),
      sql`${s.type} <> 'post' OR (${s.bodyText} COLLATE "C") ~ '[^[:space:]]' OR cardinality(${s.media}) > 0`,
    ),
    t.check(
      model.ck(NAME, 'slug_for_article'),
      sql`(${s.type} = 'article') = (${s.slug} IS NOT NULL)`,
    ),
    t.check(
      model.ck(NAME, 'slug_format'),
      sql`(${s.slug} COLLATE "C") ~ '${sql.raw(SLUG_PATTERN)}' AND char_length(${s.slug}) <= ${sql.raw(String(SLUG_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'media'),
      sql`cardinality(${s.media}) <= ${sql.raw(String(MEDIA_LIMIT))} AND array_position(${s.media}, NULL) IS NULL`,
    ),
    t.check(
      model.ck(NAME, 'title_length'),
      sql`char_length(${s.title}) <= ${sql.raw(String(TITLE_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'subtitle_length'),
      sql`char_length(${s.subtitle}) <= ${sql.raw(String(SUBTITLE_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'excerpt_length'),
      sql`char_length(${s.excerpt}) <= ${sql.raw(String(EXCERPT_MAX_LENGTH))}`,
    ),
    t.check(model.ck(NAME, 'word_count'), sql`${s.wordCount} >= 0`),
    t.check(model.ck(NAME, 'body_format'), sql`${s.bodyFormat} >= 1`),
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
      .onDelete('restrict'),
  ],
)

export class PostModel extends DataStructureProxy<PostDict>() {
  public static readonly table = posts

  static new(data: PostDict) {
    return new PostModel(data)
  }

  toStruct() {
    return this.__data__
  }

  toJSON() {
    return this.__data__
  }
}
