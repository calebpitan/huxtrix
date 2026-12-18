import * as t from 'drizzle-orm/pg-core'
import { InferSelectModel, sql } from 'drizzle-orm'

import { DataStructureProxy, model } from '../base'

const NAME = 'tags'

export type TagDict = InferSelectModel<typeof tags>

/**
 * The longest tag slug, in code points. Equal to `TAG_MAX_LENGTH` in `@hux/content`, which makes
 * the slugs; a test keeps the two in step.
 */
export const TAG_SLUG_MAX_LENGTH = 40

/**
 * The tag catalog. `slug` is what `normalizeTag` in `@hux/content` returns; only published tags
 * enter the catalog, plus the starter tags a migration seeds.
 */
export const tags = model(
  NAME,
  {
    slug: t.text().notNull(),
    /** What the suggestion list shows. Equal to `slug` for every tag today. */
    name: t.text().notNull(),
  },
  (s) => [
    // `text_pattern_ops` compares bytes, so this one index enforces the unique slug and serves the
    // prefix search in TagRepository.suggest, range and order both. Over the whole table.
    t.uniqueIndex(model.uq(NAME, s.slug)).using('btree', s.slug.op('text_pattern_ops')),
    // Deliberately weaker than normalizeTag, and independent of the database's locale: `COLLATE
    // "C"` makes lower() and `\s` ASCII-only, the same on every platform.
    t.check(
      model.ck(NAME, 'slug_shape'),
      sql`${s.slug} <> '' AND ${s.slug} = lower(${s.slug} COLLATE "C") AND (${s.slug} COLLATE "C") !~ '\\s' AND char_length(${s.slug}) <= ${sql.raw(String(TAG_SLUG_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'name_length'),
      sql`char_length(btrim(${s.name})) BETWEEN 1 AND ${sql.raw(String(TAG_SLUG_MAX_LENGTH))}`,
    ),
  ],
)

export class TagModel extends DataStructureProxy<TagDict>() {
  public static readonly table = tags

  static new(data: TagDict) {
    return new TagModel(data)
  }

  toStruct() {
    return this.__data__
  }

  toJSON() {
    return this.__data__
  }
}
