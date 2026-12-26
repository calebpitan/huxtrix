import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'

import { AssetEntity, AssetEntityMapper } from '../entities/asset'
import { AssetModel } from '../schema/asset/model'
import { DraftModel } from '../schema/draft/model'
import { type AssetContentType, AssetStatus } from '../schema/limits'
import { PostModel } from '../schema/post/model'
import { DatabaseSession } from '../type'

const assets = AssetModel.table

export interface AssetCreateInput {
  /** The signed-in user, from the session */
  ownerId: string
  /** The draft the image is for. It must exist: `fk_assets_draft_id_drafts`. */
  draftId: string | null
  /** The declared type, until confirm replaces it with the real one */
  contentType: AssetContentType
  /** The declared size in bytes, until confirm replaces it with the real one */
  byteSize: number
}

export interface AssetClaimInput {
  id: string
  /** The signed-in user, from the session */
  ownerId: string
  /** How long the claim lasts. It outlives the longest confirm, so it only matters after a crash. */
  leaseSeconds: number
  /** The age past which a pending asset can no longer be confirmed */
  maxAgeSeconds: number
}

export interface AssetReadyInput {
  id: string
  ownerId: string
  /** From the image the server wrote, never from the upload */
  contentType: AssetContentType
  byteSize: number
  width: number
  height: number
  animated: boolean
}

/** A row the cleanup removes, with what it needs to find the row's objects */
export interface AssetCleanupRow {
  id: string
  key: string | null
  status: AssetStatus
}

export interface AssetAttachInput {
  /** The post being published */
  postId: string
  /** The signed-in user, from the session */
  ownerId: string
  /** The draft the post is published from */
  draftId: string
  /** The ids found in the body, the cover, and the media */
  assetIds: readonly string[]
}

/** A ready image of a published post, as its page draws it. */
export interface PostImageRow {
  id: string
  key: string
  width: number | null
  height: number | null
  animated: boolean
}

/**
 * No post's and no draft's cover points at the asset. A cover is not always recorded on the asset
 * (`post_id`, `draft_id`), so the cleanup checks the covers themselves before it removes anything.
 */
const notACover = () =>
  and(
    sql`NOT EXISTS (SELECT 1 FROM ${PostModel.table} WHERE ${PostModel.table.coverAssetId} = ${assets.id})`,
    sql`NOT EXISTS (SELECT 1 FROM ${DraftModel.table} WHERE ${DraftModel.table.coverAssetId} = ${assets.id})`,
  )

/** An interval of `seconds`, in SQL */
const intervalOf = (seconds: number) => sql`make_interval(secs => ${seconds})`

/**
 * Uploaded images. Every method an author's call reaches takes the owner, and every such query
 * filters by it. The confirm steps after the claim, and the daily cleanup, act by id alone: the
 * claim has already checked the owner, and the cleanup belongs to no author.
 *
 * Every write after `create` is one conditional statement, so a retried or racing confirm and the
 * cleanup can never undo each other's work (docs/internal/uploads.md).
 */
export class AssetRepository<S extends DatabaseSession> {
  readonly #session: S

  constructor(session: S) {
    this.#session = session
  }

  /**
   * Records a pending asset with no key. Only the four fields of the input are written, by name:
   * a `status` or `key` that reaches it at runtime is ignored.
   */
  async create(input: AssetCreateInput): Promise<AssetEntity> {
    const values = {
      ownerId: input.ownerId,
      draftId: input.draftId,
      contentType: input.contentType,
      byteSize: input.byteSize,
    }
    const [row] = await this.#session.insert(assets).values(values).returning()
    if (!row) throw new Error('AssetRepository.create: the insert returned no row')
    return AssetEntityMapper.from(row)
  }

  /** The owner's asset with this id, or undefined (not theirs and missing are one answer). */
  async findOwned(id: string, ownerId: string): Promise<AssetEntity | undefined> {
    const [row] = await this.#session
      .select()
      .from(assets)
      .where(and(eq(assets.id, id), eq(assets.ownerId, ownerId)))

    return row ? AssetEntityMapper.from(row) : undefined
  }

  /**
   * For an upload: true when the author has a draft with this id, and that draft row is then
   * locked `FOR KEY SHARE` until the transaction ends. A delete of the draft that comes after waits
   * for the upload to commit; an upload that comes after a delete finds no draft. Call it inside a
   * transaction.
   */
  async lockDraftForUpload(draftId: string, ownerId: string): Promise<boolean> {
    const drafts = DraftModel.table
    const [row] = await this.#session
      .select({ id: drafts.id })
      .from(drafts)
      .where(and(eq(drafts.id, draftId), eq(drafts.authorId, ownerId)))
      .for('key share')

    return row !== undefined
  }

  /**
   * Takes the owner's upload lock until the transaction ends, then counts the assets they created
   * in the last `seconds`, refused ones included. From the lock on, one author's uploads run one
   * at a time, so the count is exact; other authors never wait. Call it inside a transaction.
   */
  async lockAndCountRecent(ownerId: string, seconds: number): Promise<number> {
    await this.#session.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`asset-upload:${ownerId}`}, 0))`,
    )
    const [row] = await this.#session
      .select({ count: sql<number>`count(*)::int` })
      .from(assets)
      .where(
        and(eq(assets.ownerId, ownerId), sql`${assets.createdAt} > now() - ${intervalOf(seconds)}`),
      )

    return row?.count ?? 0
  }

  /**
   * Claims a pending asset for one confirm: the owner's, younger than `maxAgeSeconds`, and with no
   * live claim. Returns the row with its claim, or undefined when it is not claimable. The claim is
   * stored to the millisecond, so `releaseClaim` can match the `Date` it returns.
   */
  async claimForConfirm(input: AssetClaimInput): Promise<AssetEntity | undefined> {
    const [row] = await this.#session
      .update(assets)
      .set({
        confirmingUntil: sql`date_trunc('milliseconds', now() + ${intervalOf(input.leaseSeconds)})`,
      })
      .where(
        and(
          eq(assets.id, input.id),
          eq(assets.ownerId, input.ownerId),
          eq(assets.status, AssetStatus.pending),
          sql`${assets.createdAt} > now() - ${intervalOf(input.maxAgeSeconds)}`,
          or(isNull(assets.confirmingUntil), lt(assets.confirmingUntil, sql`now()`)),
        ),
      )
      .returning()

    return row ? AssetEntityMapper.from(row) : undefined
  }

  /**
   * Ends a claim early, so a retry need not wait for it to expire. Only the claim taken at `until`
   * is cleared: a late release never clears the claim of a confirm that came after.
   */
  async releaseClaim(id: string, until: Date): Promise<boolean> {
    const rows = await this.#session
      .update(assets)
      .set({ confirmingUntil: null })
      .where(
        and(
          eq(assets.id, id),
          eq(assets.status, AssetStatus.pending),
          eq(assets.confirmingUntil, until),
        ),
      )
      .returning({ id: assets.id })

    return rows.length > 0
  }

  /**
   * Records the images key of a pending asset before its object is written, and returns the key
   * the row holds: `key` the first time, the earlier key on a retry, so a retry writes the same
   * object again instead of a second one. Undefined when the row is gone or no longer pending.
   */
  async recordKey(id: string, key: string): Promise<string | undefined> {
    const [row] = await this.#session
      .update(assets)
      .set({ key: sql`coalesce(${assets.key}, ${key})` })
      .where(and(eq(assets.id, id), eq(assets.status, AssetStatus.pending)))
      .returning({ key: assets.key })

    return row?.key ?? undefined
  }

  /**
   * Marks a pending asset ready with what the server wrote, and ends its claim. Undefined when the
   * row is gone or no longer pending: deleted by the cleanup, or made ready by another confirm.
   */
  async markReady(input: AssetReadyInput): Promise<AssetEntity | undefined> {
    const [row] = await this.#session
      .update(assets)
      .set({
        status: AssetStatus.ready,
        contentType: input.contentType,
        byteSize: input.byteSize,
        width: input.width,
        height: input.height,
        animated: input.animated,
        confirmingUntil: null,
      })
      .where(
        and(
          eq(assets.id, input.id),
          eq(assets.ownerId, input.ownerId),
          eq(assets.status, AssetStatus.pending),
          isNotNull(assets.key),
        ),
      )
      .returning()

    return row ? AssetEntityMapper.from(row) : undefined
  }

  /** Marks a pending asset refused with `reason` and ends its claim. False when it was not pending. */
  async markRefused(id: string, reason: string): Promise<boolean> {
    const rows = await this.#session
      .update(assets)
      .set({ status: AssetStatus.refused, refusalReason: reason, confirmingUntil: null })
      .where(and(eq(assets.id, id), eq(assets.status, AssetStatus.pending)))
      .returning({ id: assets.id })

    return rows.length > 0
  }

  /**
   * The owner's ready assets uploaded for this draft, oldest first, at most `limit`. Another
   * author's draft and a draft with no row give the same empty list.
   */
  async listReadyForDraft(draftId: string, ownerId: string, limit: number): Promise<AssetEntity[]> {
    const rows = await this.#session
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.draftId, draftId),
          eq(assets.ownerId, ownerId),
          eq(assets.status, AssetStatus.ready),
        ),
      )
      .orderBy(asc(assets.createdAt), asc(assets.id))
      .limit(limit)

    return rows.map((row) => AssetEntityMapper.from(row))
  }

  /** For the cleanup: pending and refused assets older than `seconds`, oldest first. */
  async listStale(seconds: number, limit: number): Promise<AssetCleanupRow[]> {
    return this.#session
      .select({ id: assets.id, key: assets.key, status: assets.status })
      .from(assets)
      .where(
        and(
          inArray(assets.status, [AssetStatus.pending, AssetStatus.refused]),
          sql`${assets.createdAt} < now() - ${intervalOf(seconds)}`,
        ),
      )
      .orderBy(asc(assets.createdAt))
      .limit(limit)
  }

  /**
   * For the cleanup: ready assets older than `seconds` that no draft and no post holds, oldest
   * first. Deleting a draft sets `draft_id` null; publishing sets `post_id`. An asset that a post's
   * or a draft's cover points at is never listed, whatever publish recorded on the asset.
   */
  async listOrphans(seconds: number, limit: number): Promise<AssetCleanupRow[]> {
    return this.#session
      .select({ id: assets.id, key: assets.key, status: assets.status })
      .from(assets)
      .where(
        and(
          eq(assets.status, AssetStatus.ready),
          isNull(assets.draftId),
          isNull(assets.postId),
          notACover(),
          sql`${assets.createdAt} < now() - ${intervalOf(seconds)}`,
        ),
      )
      .orderBy(asc(assets.createdAt))
      .limit(limit)
  }

  /**
   * For the cleanup, after the row's objects are deleted: deletes the row if it is still as it was
   * listed. A pending or refused row must still have that status; a ready row must still be held
   * by no draft, no post, and no cover. False when it changed in between.
   */
  async deleteForCleanup(row: AssetCleanupRow): Promise<boolean> {
    const unattached =
      row.status === AssetStatus.ready
        ? [isNull(assets.draftId), isNull(assets.postId), notACover()]
        : []
    const rows = await this.#session
      .delete(assets)
      .where(and(eq(assets.id, row.id), eq(assets.status, row.status), ...unattached))
      .returning({ id: assets.id })

    return rows.length > 0
  }

  /**
   * For a draft save that writes a cover or a gallery: of `ids`, the ones publish would attach
   * later (see {@link attachToPost}): the owner's, `ready`, uploaded for `draftId`, and on no post.
   * Their rows are locked `FOR SHARE` until the transaction ends, so none of them is deleted or
   * changed before the save commits. Call it after the draft's own row is written, so the draft
   * row is always locked before its assets, the order publish takes them in.
   */
  async lockUsableForDraft(
    ids: readonly string[],
    ownerId: string,
    draftId: string,
  ): Promise<string[]> {
    if (ids.length === 0) return []

    const rows = await this.#session
      .select({ id: assets.id })
      .from(assets)
      .where(
        and(
          inArray(assets.id, [...ids]),
          eq(assets.ownerId, ownerId),
          eq(assets.draftId, draftId),
          eq(assets.status, AssetStatus.ready),
          isNull(assets.postId),
        ),
      )
      .for('share')

    return rows.map((row) => row.id)
  }

  /**
   * For publish, before {@link attachToPost}: the status of each of `ids` that is the owner's,
   * uploaded for `draftId`, and on no post. An id that is not listed is someone else's, another
   * draft's, already a post's, or gone: publish says the image is not usable, the same answer for
   * each, so the answer tells nothing about another person's images. The rows are locked `FOR
   * SHARE` until the transaction ends, so a ready image is not deleted before it is attached. Call
   * it after the draft's row is locked, the order a draft save takes them in.
   */
  async statusesForDraft(
    ids: readonly string[],
    ownerId: string,
    draftId: string,
  ): Promise<Map<string, AssetStatus>> {
    if (ids.length === 0) return new Map()

    const rows = await this.#session
      .select({ id: assets.id, status: assets.status })
      .from(assets)
      .where(
        and(
          inArray(assets.id, [...ids]),
          eq(assets.ownerId, ownerId),
          eq(assets.draftId, draftId),
          isNull(assets.postId),
        ),
      )
      .orderBy(asc(assets.id))
      .for('share')

    return new Map(rows.map((row) => [row.id, row.status]))
  }

  /**
   * For publish: marks the draft's images as the post's. An asset belongs to one draft and then to
   * one post, so only a row that is the owner's, `ready`, uploaded for `draftId`, and not attached
   * to a post yet is marked; any other id in `assetIds` is skipped. Returns the ids it marked, for
   * publish to compare with the ids it asked for.
   */
  async attachToPost(input: AssetAttachInput): Promise<string[]> {
    if (input.assetIds.length === 0) return []

    const rows = await this.#session
      .update(assets)
      .set({ postId: input.postId })
      .where(
        and(
          eq(assets.ownerId, input.ownerId),
          inArray(assets.id, [...input.assetIds]),
          eq(assets.status, AssetStatus.ready),
          eq(assets.draftId, input.draftId),
          isNull(assets.postId),
        ),
      )
      .returning({ id: assets.id })

    return rows.map((row) => row.id)
  }

  /**
   * The ready images of a published post, at most `limit`, oldest first. Scoped to the owner, the
   * post's author, like every read here. The post's page picks from this set by the ids its body,
   * cover and media name; no id from the body is ever sent to the database. Served by
   * `ix_assets_post_id`.
   */
  async readyForPost(postId: string, ownerId: string, limit: number): Promise<PostImageRow[]> {
    const rows = await this.#session
      .select({
        id: assets.id,
        key: assets.key,
        width: assets.width,
        height: assets.height,
        animated: assets.animated,
      })
      .from(assets)
      .where(
        and(
          eq(assets.postId, postId),
          eq(assets.ownerId, ownerId),
          eq(assets.status, AssetStatus.ready),
        ),
      )
      .orderBy(asc(assets.createdAt), asc(assets.id))
      .limit(limit)

    // `ck_assets_ready_has_key` makes a ready row's key present; a null one is skipped, not trusted.
    return rows.flatMap((row) => (row.key === null ? [] : [{ ...row, key: row.key }]))
  }
}
