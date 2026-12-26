import { and, eq, inArray, isNull, sql } from 'drizzle-orm'

import { TagEntity, TagEntityMapper } from '../entities/tag'
import { TagDict, TagModel } from '../schema/tag/model'
import { DatabaseSession, LoadOptions } from '../type'
import { ExecutionOptions, Mapper, RepositoryFactory } from './base'

const KEY = 'tag'
const LOAD_OPTIONS = {} as const satisfies LoadOptions<'tag'>

/**
 * The highest code point. Every slug that starts with a prefix sorts, byte by byte, at or above
 * the prefix and below the prefix followed by this character: UTF-8 keeps code point order, and a
 * slug never holds U+10FFFF, which is not a letter, a mark, or a digit.
 */
const RANGE_END = '\u{10FFFF}'

const encoder = new TextEncoder()

/** Byte order of the UTF-8 spelling, the order `text_pattern_ops` keeps `uq_tags_slug` in. */
function byteOrder(a: string, b: string): number {
  return Buffer.compare(encoder.encode(a), encoder.encode(b))
}

/** Repository for the tag catalog. */
export class TagRepository<S extends DatabaseSession> extends RepositoryFactory(
  KEY,
  TagModel.table,
  LOAD_OPTIONS,
)<S, TagEntity, Mapper<TagDict, TagEntity>> {
  constructor(public readonly session: S) {
    super(session, TagEntityMapper)
  }

  /**
   * Tags whose slug starts with `prefix`, in byte order, at most `limit` of them.
   *
   * The prefix is a range under the pattern operators (`~>=~`, `~<~`), which `uq_tags_slug`
   * (`text_pattern_ops`) serves with the prefix as a bound parameter, and in a generic plan. A
   * `LIKE $1 || '%'` is indexable only when the planner can see the pattern. `ORDER BY ... USING
   * ~<~` is that index's own order, so the scan stops after `limit` rows instead of sorting.
   * Characters `LIKE` treats as wildcards (`%`, `_`) are plain characters here.
   */
  async suggest(prefix: string, limit: number): Promise<TagEntity[]> {
    const rows = await this.suggestQuery(prefix, limit)
    return rows.map(TagEntityMapper.from)
  }

  /** The statement {@link suggest} sends, unexecuted, so a test can `EXPLAIN` it as sent. */
  suggestQuery(prefix: string, limit: number) {
    const table = TagModel.table
    return this.session
      .select()
      .from(table)
      .where(
        and(
          isNull(table.deletedAt),
          sql`${table.slug} ~>=~ ${prefix}`,
          sql`${table.slug} ~<~ ${prefix + RANGE_END}`,
        ),
      )
      .orderBy(sql`${table.slug} USING ~<~`)
      .limit(limit)
  }

  /**
   * For publish: the tags with these slugs, made where missing, in the order given. A slug is what
   * `normalizeTag` returns; a new tag's name is its slug. A soft-deleted tag is reused as it is.
   *
   * The missing ones are inserted in one statement, sorted by slug in byte order, with `ON
   * CONFLICT (slug) DO NOTHING`. Two publishes that make the same new tags therefore take their
   * index entries in the same order whatever order their authors typed them in: the second waits
   * for the first and inserts nothing, and neither deadlocks. Served by `uq_tags_slug`.
   */
  async ensure(slugs: readonly string[]): Promise<TagEntity[]> {
    const unique = [...new Set(slugs)]
    if (unique.length === 0) return []
    const table = TagModel.table

    const sorted = [...unique].sort(byteOrder)
    await this.session
      .insert(table)
      .values(sorted.map((slug) => ({ slug, name: slug })))
      .onConflictDoNothing({ target: table.slug })

    const rows = await this.session.select().from(table).where(inArray(table.slug, unique))
    const bySlug = new Map(rows.map((row) => [row.slug, TagEntityMapper.from(row)]))
    return unique.map((slug) => {
      const tag = bySlug.get(slug)
      if (!tag) throw new Error(`TagRepository.ensure: no row for ${slug} after the insert`)
      return tag
    })
  }

  /** The tag with this slug, or undefined. */
  async findBySlug(slug: string, options: ExecutionOptions = {}): Promise<TagEntity | undefined> {
    const table = TagModel.table
    const [row] = await this.session
      .select()
      .from(table)
      .where(this._withRedacted(options.redacted, eq(table.slug, slug)))
      .limit(1)

    return row ? TagEntityMapper.from(row) : undefined
  }
}
