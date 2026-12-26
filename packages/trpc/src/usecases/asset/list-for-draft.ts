import { ID } from '@hux/datasource'

import { Effect } from 'effect'
import z from 'zod'

import { AssetReadEntity, AssetReadEntityMapper } from '../../entities/asset'
import { StorageUnavailableError } from '../../server/errors/asset/storage-unavailable'
import { LIST_FOR_DRAFT_LIMIT } from '../../services/image/limits'
import { AssetRepositoryDep, StorageDep } from '../../services/injection'
import { isStorageConfigured } from '../../services/storage/unconfigured'

export const listAssetsForDraftInput = z.object({ draftId: ID })

export type ListAssetsForDraftInput = z.infer<typeof listAssetsForDraftInput>

export const listAssetsForDraftOutput = z.object({
  images: z.array(AssetReadEntity),
  /**
   * `true` when every ready image of the draft is in `images`. `false` when the list was cut at
   * `LIST_FOR_DRAFT_LIMIT`: an id not in it may still be the draft's, so a client must not treat
   * it as gone.
   */
  complete: z.boolean(),
})

export type ListAssetsForDraftOutput = z.infer<typeof listAssetsForDraftOutput>

/**
 * The author's ready images of a draft, oldest first, at most `LIST_FOR_DRAFT_LIMIT`, and whether
 * that is all of them: one more row is asked for, and its presence is the answer. A draft that is
 * not the author's, or has no row, gives the same empty, complete list: the answer says nothing
 * about whether it exists. Pending and refused uploads are not listed.
 */
export function listAssetsForDraftUseCase(input: ListAssetsForDraftInput, ownerId: string) {
  return Effect.gen(function* () {
    const storage = yield* StorageDep
    if (!isStorageConfigured(storage)) return yield* Effect.fail(new StorageUnavailableError())

    const assets = yield* AssetRepositoryDep
    const rows = yield* Effect.promise(() =>
      assets.listReadyForDraft(input.draftId, ownerId, LIST_FOR_DRAFT_LIMIT + 1),
    )
    const complete = rows.length <= LIST_FOR_DRAFT_LIMIT
    const images = rows
      .slice(0, LIST_FOR_DRAFT_LIMIT)
      .map((row) => AssetReadEntityMapper.fromReady(row, (key) => storage.publicUrl(key)))
    return { images, complete }
  })
}
