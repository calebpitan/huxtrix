import { and, desc, eq, sql } from 'drizzle-orm'

import { DraftEntity, DraftEntityMapper } from '../entities/draft'
import { DraftModel } from '../schema/draft/model'
import { PostType, Visibility } from '../schema/limits'
import { PostModel } from '../schema/post/model'
import { DatabaseSession } from '../type'

const drafts = DraftModel.table

/** The most drafts {@link DraftRepository.listByAuthor} returns, and its default. */
export const DRAFT_LIST_LIMIT = 200

/** The fields a save changed. A key left out is not written; on a first save it takes its default. */
export interface DraftChanges {
  type?: PostType
  title?: string
  subtitle?: string
  body?: DraftEntity['body']
  bodyFormat?: number
  spaceId?: string | null
  coverAssetId?: string | null
  tags?: readonly string[]
  media?: readonly string[]
  visibility?: Visibility
  rewardsEnabled?: boolean
}

export interface DraftSaveInput {
  /** The draft's ULID, generated in the browser */
  id: string
  /** The signed-in user, from the session; never from input */
  authorId: string
  /** The revision the caller's copy is based on; 0 for a draft it has never seen stored */
  baseRevision: number
  /** Identifies this save; a retry sends the same value */
  saveId: string
  changes: DraftChanges
}

export type DraftSaveOutcome =
  /** Written: a new draft at revision 1, or the next revision */
  | { kind: 'applied'; draft: DraftEntity }
  /** This save id was already applied; nothing was written again */
  | { kind: 'repeated'; draft: DraftEntity }
  /** The draft moved on since the base revision; `draft` is the stored copy */
  | { kind: 'stale'; draft: DraftEntity }
  /** No draft of this author has this id: someone else's, deleted, or published */
  | { kind: 'not-found' }

export interface DraftSummary {
  id: string
  type: PostType
  title: string
  updatedAt: Date
}

/**
 * The drafts of one author. Every method takes the author, and every query filters by it: there is
 * no read, update, or delete by id alone (#64 was that bug). The one exception is
 * {@link DraftRepository.isIdInUse}, which answers only whether an id is in use and reads nothing
 * of the draft. Run the methods on the transaction of the call.
 */
export class DraftRepository<S extends DatabaseSession> {
  readonly #session: S

  constructor(session: S) {
    this.#session = session
  }

  /**
   * One conditional write; the row it wrote, or undefined when its condition did not hold.
   *
   * - Base revision 0: `INSERT ... ON CONFLICT (id) DO NOTHING`, at revision 1. Then, only when it
   *   inserted, one indexed read of `posts.draft_id` in a new statement: if a post was published
   *   from this id, the row just inserted is deleted again and nothing is returned. The read is a
   *   statement of its own so it sees a publish that committed while the insert waited.
   * - Base revision 1 or more: `UPDATE ... WHERE id AND author_id AND revision = base`. It never
   *   inserts, so a draft deleted elsewhere does not come back.
   */
  async write(input: DraftSaveInput): Promise<DraftEntity | undefined> {
    const { baseRevision } = input
    if (!Number.isInteger(baseRevision) || baseRevision < 0) {
      throw new RangeError(`baseRevision must be a whole number from 0, got ${baseRevision}`)
    }

    const values = DraftEntityMapper.pinto(input.changes)

    if (baseRevision === 0) {
      const [inserted] = await this.#session
        .insert(drafts)
        .values({
          ...values,
          id: input.id,
          authorId: input.authorId,
          revision: 1,
          lastSaveId: input.saveId,
        })
        .onConflictDoNothing({ target: drafts.id })
        .returning()

      if (!inserted) return undefined
      if (await this.#publishedFrom(input.id)) {
        await this.#session
          .delete(drafts)
          .where(and(eq(drafts.id, input.id), eq(drafts.authorId, input.authorId)))
        return undefined
      }

      return DraftEntityMapper.from(inserted)
    }

    const [updated] = await this.#session
      .update(drafts)
      .set({
        ...values,
        revision: sql`${drafts.revision} + 1`,
        lastSaveId: input.saveId,
        // The database's clock, the same one every save uses. Without this line the column's
        // $onUpdate would write the app server's clock instead.
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(drafts.id, input.id),
          eq(drafts.authorId, input.authorId),
          eq(drafts.revision, baseRevision),
        ),
      )
      .returning()

    return updated ? DraftEntityMapper.from(updated) : undefined
  }

  /**
   * {@link write}, then, only when it wrote nothing, one read of the author's draft that tells why:
   * no row is `not-found`, the same save id is `repeated`, anything else is `stale` with the stored
   * copy. One or two statements, on this repository's session.
   */
  async save(input: DraftSaveInput): Promise<DraftSaveOutcome> {
    const written = await this.write(input)
    if (written) return { kind: 'applied', draft: written }

    const current = await this.findOwned(input.id, input.authorId)
    if (!current) return { kind: 'not-found' }
    if (current.lastSaveId === input.saveId) return { kind: 'repeated', draft: current }
    return { kind: 'stale', draft: current }
  }

  /** The author's draft with this id, or undefined (not theirs and missing are one answer). */
  async findOwned(id: string, authorId: string): Promise<DraftEntity | undefined> {
    const [row] = await this.#session
      .select()
      .from(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.authorId, authorId)))

    return row ? DraftEntityMapper.from(row) : undefined
  }

  /**
   * The author's drafts, most recently edited first, without their bodies. Sorted by `updated_at`
   * and then `created_at`, both written by the server. The id carries the browser's clock, so it
   * never decides the order; it is the last key only so that rows with equal times (written in one
   * statement, or in two transactions in the same microsecond) come back in a fixed order. The
   * limit is clamped to 1 to {@link DRAFT_LIST_LIMIT}.
   */
  async listByAuthor(authorId: string, options: { limit?: number } = {}): Promise<DraftSummary[]> {
    const asked = Math.trunc(options.limit ?? DRAFT_LIST_LIMIT)
    const limit = Math.min(Math.max(asked, 1), DRAFT_LIST_LIMIT)

    return this.#session
      .select({
        id: drafts.id,
        type: drafts.type,
        title: drafts.title,
        updatedAt: drafts.updatedAt,
      })
      .from(drafts)
      .where(eq(drafts.authorId, authorId))
      .orderBy(desc(drafts.updatedAt), desc(drafts.createdAt), desc(drafts.id))
      .limit(limit)
  }

  /** Deletes the author's draft; false when they have none with this id. One statement. */
  async deleteOwned(id: string, authorId: string): Promise<boolean> {
    const deleted = await this.#session
      .delete(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.authorId, authorId)))
      .returning({ id: drafts.id })

    return deleted.length > 0
  }

  /** How many drafts the author has. One count on `ix_drafts_author_id`. */
  async countByAuthor(authorId: string): Promise<number> {
    const [row] = await this.#session
      .select({ n: sql<number>`count(*)::int` })
      .from(drafts)
      .where(eq(drafts.authorId, authorId))

    return row?.n ?? 0
  }

  /**
   * True when any author holds this id: a draft has it, or a post was published from it (deleted
   * posts included). The only read by id alone, and it answers nothing else: not whose it is, not
   * what it holds. A first save on an id in use would not create a draft. One statement, on the
   * primary key and `uq_posts_draft_id`.
   */
  async isIdInUse(id: string): Promise<boolean> {
    const [row] = await this.#session.execute<{ used: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM ${drafts} WHERE ${drafts.id} = ${id})
          OR EXISTS (SELECT 1 FROM ${PostModel.table} WHERE ${PostModel.table.draftId} = ${id})
          AS used`)

    return row?.used === true
  }

  /** True when a draft with this id exists and is the author's. */
  async isAuthor(id: string, authorId: string): Promise<boolean> {
    const [row] = await this.#session
      .select({ id: drafts.id })
      .from(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.authorId, authorId)))

    return row !== undefined
  }

  /**
   * For publish: the author's draft at exactly `revision`, with its row locked until the
   * transaction ends (`SELECT ... FOR UPDATE`). A save that comes after waits, and finds no row
   * once publish has deleted the draft. A save that came first has moved the revision, and this
   * returns undefined. Call it inside the publish transaction.
   */
  async lockForPublish(
    id: string,
    authorId: string,
    revision: number,
  ): Promise<DraftEntity | undefined> {
    const [row] = await this.#session
      .select()
      .from(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.authorId, authorId), eq(drafts.revision, revision)))
      .for('update')

    return row ? DraftEntityMapper.from(row) : undefined
  }

  async #publishedFrom(draftId: string): Promise<boolean> {
    const [post] = await this.#session
      .select({ id: PostModel.table.id })
      .from(PostModel.table)
      .where(eq(PostModel.table.draftId, draftId))
      .limit(1)

    return post !== undefined
  }
}
