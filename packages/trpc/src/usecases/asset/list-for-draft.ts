import { ID } from '@hux/datasource'

import { Effect } from 'effect'
import z from 'zod'

import { AssetReadEntityMapper } from '../../entities/asset'
import { StorageUnavailableError } from '../../server/errors/asset/storage-unavailable'
import { LIST_FOR_DRAFT_LIMIT } from '../../services/image/limits'
import { AssetRepositoryDep, StorageDep } from '../../services/injection'
import { isStorageConfigured } from '../../services/storage/unconfigured'

export const listAssetsForDraftInput = z.object({ draftId: ID })

export type ListAssetsForDraftInput = z.infer<typeof listAssetsForDraftInput>

/**
 * The author's ready images of a draft, oldest first, at most `LIST_FOR_DRAFT_LIMIT`. A draft that
 * is not the author's, or has no row, gives the same empty list: the answer says nothing about
 * whether it exists. Pending and refused uploads are not listed.
 */
export function listAssetsForDraftUseCase(input: ListAssetsForDraftInput, ownerId: string) {
  return Effect.gen(function* () {
    const storage = yield* StorageDep
    if (!isStorageConfigured(storage)) return yield* Effect.fail(new StorageUnavailableError())

    const assets = yield* AssetRepositoryDep
    const rows = yield* Effect.promise(() =>
      assets.listReadyForDraft(input.draftId, ownerId, LIST_FOR_DRAFT_LIMIT),
    )
    return rows.map((row) => AssetReadEntityMapper.fromReady(row, (key) => storage.publicUrl(key)))
  })
}
