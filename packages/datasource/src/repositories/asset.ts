import { and, eq, inArray } from 'drizzle-orm'

import { AssetEntity, AssetEntityMapper } from '../entities/asset'
import { AssetModel } from '../schema/asset/model'
import type { AssetContentType } from '../schema/limits'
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

  /** Records a pending asset with no key. */
  async create(input: AssetCreateInput): Promise<AssetEntity> {
    const [row] = await this.#session.insert(assets).values(input).returning()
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
   * For publish: marks the owner's assets among `assetIds` as used by the post. An id that is not
   * the owner's is skipped. Returns the ids it marked.
   */
  async attachToPost(
    postId: string,
    ownerId: string,
    assetIds: readonly string[],
  ): Promise<string[]> {
    if (assetIds.length === 0) return []

    const rows = await this.#session
      .update(assets)
      .set({ postId })
      .where(and(eq(assets.ownerId, ownerId), inArray(assets.id, [...assetIds])))
      .returning({ id: assets.id })

    return rows.map((row) => row.id)
  }
}
