import { type AssetRepository, type DatabaseSession, ID } from '@hux/datasource'

import { Effect } from 'effect'
import z from 'zod'

import { StorageUnavailableError } from '../../server/errors/asset/storage-unavailable'
import { AssetTooLargeError } from '../../server/errors/asset/too-large'
import { AssetTypeNotAllowedError } from '../../server/errors/asset/type-not-allowed'
import { UploadLimitReachedError } from '../../server/errors/asset/upload-limit-reached'
import { DraftNotFoundError } from '../../server/errors/draft/not-found'
import { assetUploadKey } from '../../services/asset/keys'
import {
  MAX_UPLOAD_BYTES,
  UPLOADS_PER_DAY,
  UPLOAD_COUNT_WINDOW_SECONDS,
  UPLOAD_URL_TTL_SECONDS,
} from '../../services/image/limits'
import { isImageType } from '../../services/image/sniff'
import { AssetRepositoryDep, StorageDep } from '../../services/injection'
import type { Storage } from '../../services/storage/types'
import { isStorageConfigured } from '../../services/storage/unconfigured'
import { fromAssetWork, oneOf } from './effect'

export const createUploadInput = z.object({
  draftId: ID,
  /** Checked against the four image types in the use case, so a refusal has its own reason */
  contentType: z.string().max(100),
  byteSize: z
    .int()
    .min(1)
    .max(2 ** 31 - 1),
})

export type CreateUploadInput = z.infer<typeof createUploadInput>

export const createUploadOutput = z.object({
  id: ID,
  /** The signed PUT URL. A credential until it expires: never logged. */
  uploadUrl: z.string(),
  /** The headers the PUT must carry, exactly as given */
  headers: z.object({ 'content-type': z.string() }),
  expiresAt: z.date(),
  /**
   * How long the address lives, from when the server signed it. A browser counts this on its own
   * clock from when it sent the call: its clock and the server's may disagree by minutes.
   */
  expiresInSeconds: z.number().int().positive(),
})

export type CreateUploadOutput = z.infer<typeof createUploadOutput>

const isCreateUploadFailure = oneOf<
  | AssetTypeNotAllowedError
  | AssetTooLargeError
  | StorageUnavailableError
  | DraftNotFoundError
  | UploadLimitReachedError
>([
  AssetTypeNotAllowedError,
  AssetTooLargeError,
  StorageUnavailableError,
  DraftNotFoundError,
  UploadLimitReachedError,
])

interface CreateUploadDeps {
  assets: AssetRepository<DatabaseSession>
  storage: Storage
}

async function createUpload(
  input: CreateUploadInput,
  ownerId: string,
  { assets, storage }: CreateUploadDeps,
): Promise<CreateUploadOutput> {
  // Refused before any query
  if (!isImageType(input.contentType)) throw new AssetTypeNotAllowedError()
  if (input.byteSize > MAX_UPLOAD_BYTES) throw new AssetTooLargeError()
  if (!isStorageConfigured(storage)) throw new StorageUnavailableError()

  // Locks the draft row, so a delete of the draft cannot slip between this check and the insert.
  if (!(await assets.lockDraftForUpload(input.draftId, ownerId))) throw new DraftNotFoundError()

  const recent = await assets.lockAndCountRecent(ownerId, UPLOAD_COUNT_WINDOW_SECONDS)
  if (recent >= UPLOADS_PER_DAY) throw new UploadLimitReachedError()

  const asset = await assets.create({
    ownerId,
    draftId: input.draftId,
    contentType: input.contentType,
    byteSize: input.byteSize,
  })
  const signed = await storage.signUpload({
    key: assetUploadKey(asset.id),
    contentType: input.contentType,
    byteSize: input.byteSize,
    expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
  })

  return {
    id: asset.id,
    uploadUrl: signed.url,
    headers: signed.headers,
    expiresAt: signed.expiresAt,
    expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
  }
}

/**
 * Records a pending asset for the author's draft and signs a PUT for its upload. Runs in the
 * mutation's transaction: every statement is quick and nothing goes over the network.
 *
 * Refuses, before any query, a type that is not JPEG, PNG, WebP, or GIF, a size over 10 MiB, and
 * a runtime with no storage. Then a draft that is not the author's, and an author who has created
 * `UPLOADS_PER_DAY` uploads in the last 24 hours.
 */
export function createUploadUseCase(input: CreateUploadInput, ownerId: string) {
  return Effect.gen(function* () {
    const assets = yield* AssetRepositoryDep
    const storage = yield* StorageDep
    return yield* fromAssetWork(
      () => createUpload(input, ownerId, { assets, storage }),
      isCreateUploadFailure,
    )
  })
}
