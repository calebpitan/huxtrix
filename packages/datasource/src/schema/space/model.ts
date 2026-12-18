import * as t from 'drizzle-orm/pg-core'
import { InferSelectModel, sql } from 'drizzle-orm'

import { DataStructureProxy, model } from '../base'

const NAME = 'spaces'

export type SpaceDict = InferSelectModel<typeof spaces>

/** The longest space slug, in code points */
export const SPACE_SLUG_MAX_LENGTH = 64
/** The longest space name, in code points */
export const SPACE_NAME_MAX_LENGTH = 64
/** The longest space description, in code points */
export const SPACE_DESCRIPTION_MAX_LENGTH = 500

/**
 * A community an article is published to. Addressed by `slug` in URLs and by `id` in foreign keys.
 * Rows are seeded by a migration; the app cannot create, edit, or delete one yet.
 */
export const spaces = model(
  NAME,
  {
    /** URL form: lower-case ASCII letters and digits, in hyphen-separated words */
    slug: t.text().notNull(),
    /** The display name, such as "Maths & Science" */
    name: t.text().notNull(),
    description: t.text().default('').notNull(),
  },
  (s) => [
    // Over the whole table, soft-deleted rows included, so a slug in a URL is never reused.
    t.uniqueIndex(model.uq(NAME, s.slug)).on(s.slug),
    t.check(
      model.ck(NAME, 'slug_shape'),
      sql`${s.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${s.slug}) <= ${sql.raw(String(SPACE_SLUG_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'name_length'),
      sql`char_length(btrim(${s.name})) BETWEEN 1 AND ${sql.raw(String(SPACE_NAME_MAX_LENGTH))}`,
    ),
    t.check(
      model.ck(NAME, 'description_length'),
      sql`char_length(${s.description}) <= ${sql.raw(String(SPACE_DESCRIPTION_MAX_LENGTH))}`,
    ),
  ],
)

export class SpaceModel extends DataStructureProxy<SpaceDict>() {
  public static readonly table = spaces

  static new(data: SpaceDict) {
    return new SpaceModel(data)
  }

  toStruct() {
    return this.__data__
  }

  toJSON() {
    return this.__data__
  }
}
