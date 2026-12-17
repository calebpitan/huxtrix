import { and, eq, inArray, isNull } from 'drizzle-orm'

import { AssetEntity, AssetEntityMapper } from '../entities/asset'
import { AssetModel } from '../schema/asset/model'
import { type AssetContentType, AssetStatus } from '../schema/limits'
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

/**
 * Uploaded images. Every method takes the owner, and every query filters by it: there is no read,
 * update, or delete by id alone. Confirm, its lease, and the daily cleanup belong to the upload
 * service (#75), which adds its own methods.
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
}
