import { type AssetEntity, type AssetRepository, type DatabaseSession, ID } from '@hux/datasource'
import { getLogger } from '@hux/logger'

import { Effect } from 'effect'
import z from 'zod'

import { type AssetReadEntity, AssetReadEntityMapper } from '../../entities/asset'
import { AssetAnimationTooLargeError } from '../../server/errors/asset/animation-too-large'
import { AssetBusyError } from '../../server/errors/asset/busy'
import { AssetNotAnImageError } from '../../server/errors/asset/not-an-image'
import { AssetNotFoundError } from '../../server/errors/asset/not-found'
import { AssetProcessingTimeoutError } from '../../server/errors/asset/processing-timeout'
import { StorageUnavailableError } from '../../server/errors/asset/storage-unavailable'
import { AssetTooLargeError } from '../../server/errors/asset/too-large'
import { AssetTooManyFramesError } from '../../server/errors/asset/too-many-frames'
import { AssetTooManyPixelsError } from '../../server/errors/asset/too-many-pixels'
import { AssetTooWideOrTallError } from '../../server/errors/asset/too-wide-or-tall'
import { AssetTypeMismatchError } from '../../server/errors/asset/type-mismatch'
import { AssetUploadExpiredError } from '../../server/errors/asset/upload-expired'
import { AssetUploadMissingError } from '../../server/errors/asset/upload-missing'
import { type ErrorReason, isErrorReason } from '../../server/errors/reasons'
import { IMAGE_CACHE_CONTROL, assetUploadKey, newAssetImageKey } from '../../services/asset/keys'
import {
  CONFIRM_BUDGET_MS,
  CONFIRM_LEASE_SECONDS,
  CONFIRM_WINDOW_SECONDS,
  MAX_UPLOAD_BYTES,
} from '../../services/image/limits'
import { type ImageRefusal, isImageRefusal, processImage } from '../../services/image/process'
import { type ImageSlots, imageSlots } from '../../services/image/slots'
import { AssetRepositoryDep, StorageDep } from '../../services/injection'
import {
  ObjectTooLargeError,
  type StorageFailureFields,
  storageFailureFields,
} from '../../services/storage/errors'
import type { Storage } from '../../services/storage/types'
import { isStorageConfigured } from '../../services/storage/unconfigured'
import { fromAssetWork, oneOf } from './effect'

export const confirmAssetInput = z.object({ id: ID })

export type ConfirmAssetInput = z.infer<typeof confirmAssetInput>

/** How a confirm ended, in its log line */
export type ConfirmOutcome =
  | 'ready'
  | 'already-ready'
  | 'refused'
  | 'refused-again'
  | 'busy'
  | 'missing'
  | 'expired'
  | 'not-found'
  | 'unavailable'
  | 'fault'

/**
 * The one line every confirm writes. Only values written by code: counts, a format, a closed set
 * of outcomes and checks, a libvips operation name, a storage failure's fields. Never a key, an
 * id, a URL, a message, or an error object.
 */
export interface ConfirmLogLine {
  outcome: ConfirmOutcome
  durationMs: number
  reason?: ErrorReason
  /** For `asset-not-an-image`: which check refused */
  check?: string
  /** For `asset-not-an-image`: the libvips operation that failed, when its message names one */
  operation?: string
  inputBytes?: number
  outputBytes?: number
  pixels?: number
  frames?: number
  format?: string
  /** The storage call that failed the confirm */
  storage?: StorageFailureFields
  /** The best-effort delete of the upload that failed; the bucket's lifecycle rule removes it */
  uploadDelete?: StorageFailureFields
}

export type ConfirmFailure =
  | ImageRefusal
  | AssetBusyError
  | AssetNotFoundError
  | AssetUploadMissingError
  | AssetUploadExpiredError
  | StorageUnavailableError

const isConfirmFailure = oneOf<ConfirmFailure>([
  AssetNotAnImageError,
  AssetTypeMismatchError,
  AssetTooLargeError,
  AssetTooManyPixelsError,
  AssetTooWideOrTallError,
  AssetTooManyFramesError,
  AssetAnimationTooLargeError,
  AssetProcessingTimeoutError,
  AssetBusyError,
  AssetNotFoundError,
  AssetUploadMissingError,
  AssetUploadExpiredError,
  StorageUnavailableError,
])

/** A refusal rebuilt from the reason a refused row stores. A mismatch names no types. */
const STORED_REFUSALS: Partial<Record<ErrorReason, () => ImageRefusal>> = {
  'asset-not-an-image': () => new AssetNotAnImageError({}),
  'asset-type-mismatch': () => new AssetTypeMismatchError({}),
  'asset-too-large': () => new AssetTooLargeError(),
  'asset-too-many-pixels': () => new AssetTooManyPixelsError(),
  'asset-too-wide-or-tall': () => new AssetTooWideOrTallError(),
  'asset-too-many-frames': () => new AssetTooManyFramesError(),
  'asset-animation-too-large': () => new AssetAnimationTooLargeError(),
  'asset-processing-timeout': () => new AssetProcessingTimeoutError(),
}

function storedRefusal(reason: string | null): ImageRefusal {
  const rebuild = isErrorReason(reason) ? STORED_REFUSALS[reason] : undefined
  return rebuild ? rebuild() : new AssetNotAnImageError({})
}

function outcomeOf(error: unknown): ConfirmOutcome {
  if (isImageRefusal(error)) return 'refused'
  if (error instanceof AssetBusyError) return 'busy'
  if (error instanceof AssetUploadMissingError) return 'missing'
  if (error instanceof AssetUploadExpiredError) return 'expired'
  if (error instanceof AssetNotFoundError) return 'not-found'
  if (error instanceof StorageUnavailableError) return 'unavailable'
  return 'fault'
}

export interface ConfirmDeps {
  assets: AssetRepository<DatabaseSession>
  storage: Storage
  slots: ImageSlots
}

/** One confirm, from the claim on. Written to the line as it goes. */
class Confirmation {
  readonly #row: AssetEntity
  readonly #deps: ConfirmDeps
  readonly #line: Partial<ConfirmLogLine>
  readonly #signal: AbortSignal
  /** True once the row has left `pending`, by this confirm or another */
  #settled = false

  constructor(
    row: AssetEntity,
    deps: ConfirmDeps,
    line: Partial<ConfirmLogLine>,
    signal: AbortSignal,
  ) {
    this.#row = row
    this.#deps = deps
    this.#line = line
    this.#signal = signal
  }

  async run(): Promise<AssetEntity> {
    try {
      return await this.#checkAndStore()
    } finally {
      if (!this.#settled) await this.#releaseClaim()
    }
  }

  async #checkAndStore(): Promise<AssetEntity> {
    const { storage, assets } = this.#deps
    const row = this.#row
    const upload = assetUploadKey(row.id)
    const signal = this.#signal

    // C2: the upload is there, and no larger than declared
    const head = await this.#storageCall(() => storage.head('uploads', upload, { signal }))
    if (!head) throw new AssetUploadMissingError()
    this.#line.inputBytes = head.byteSize
    if (head.byteSize > MAX_UPLOAD_BYTES || head.byteSize > row.byteSize) {
      return this.#refuse(new AssetTooLargeError())
    }

    // C3: read it, capped
    let bytes: Uint8Array | null
    try {
      bytes = await this.#storageCall(() =>
        storage.read('uploads', upload, MAX_UPLOAD_BYTES, { signal }),
      )
    } catch (error) {
      if (error instanceof ObjectTooLargeError) return this.#refuse(new AssetTooLargeError())
      throw error
    }
    if (!bytes) throw new AssetUploadMissingError()

    // C4, C5: check and re-encode
    let image: Awaited<ReturnType<typeof processImage>>
    try {
      image = await processImage(bytes, row.contentType)
    } catch (error) {
      if (isImageRefusal(error)) return this.#refuse(error)
      throw error
    }
    this.#line.outputBytes = image.body.byteLength
    this.#line.frames = image.frames
    this.#line.pixels = image.width * image.height * image.frames
    this.#line.format = image.contentType

    // C6a: record the key before writing, so no object is ever written that no row names
    const key = await assets.recordKey(row.id, newAssetImageKey(image.contentType))
    if (!key) return this.#afterLostRow(undefined)

    // C6: write the image
    await this.#storageCall(() =>
      storage.write(
        'images',
        key,
        image.body,
        { contentType: image.contentType, cacheControl: IMAGE_CACHE_CONTROL },
        { signal },
      ),
    )

    // C7: commit
    const ready = await assets.markReady({
      id: row.id,
      ownerId: row.ownerId,
      contentType: image.contentType,
      byteSize: image.body.byteLength,
      width: image.width,
      height: image.height,
      animated: image.animated,
    })
    if (!ready) return this.#afterLostRow(key)

    this.#settled = true
    this.#line.outcome = 'ready'
    // C8
    await this.#deleteUpload()
    return ready
  }

  /**
   * C4r: the row becomes `refused` with the reason, the upload is deleted, and the refusal is sent.
   * When the update fails, the refusal is sent all the same, and the upload is kept: the row stays
   * pending, so a retry reads the same upload and refuses again, instead of answering
   * `asset-upload-missing` for a file that was refused.
   */
  async #refuse(refusal: ImageRefusal): Promise<never> {
    try {
      this.#settled = await this.#deps.assets.markRefused(this.#row.id, refusal.reason)
    } catch {
      this.#settled = false
    }
    if (this.#settled) await this.#deleteUpload()
    throw refusal
  }

  /**
   * C7b: the row left `pending` while this confirm worked. Another confirm made it ready: answer
   * with it and delete nothing. The cleanup deleted it: delete the image this confirm wrote.
   */
  async #afterLostRow(key: string | undefined): Promise<AssetEntity> {
    const current = await this.#deps.assets.findOwned(this.#row.id, this.#row.ownerId)
    if (current?.status === 'ready') {
      this.#settled = true
      this.#line.outcome = 'already-ready'
      return current
    }
    if (!current) {
      this.#settled = true
      if (key) {
        try {
          await this.#deps.storage.delete('images', key, { signal: this.#signal })
        } catch (error) {
          this.#line.storage = storageFailureFields(error)
        }
      }
      throw new AssetNotFoundError()
    }
    throw new Error(`Confirm lost its row to an unexpected status: ${current.status}`)
  }

  /** C8, and after a refusal. Best effort: the uploads bucket's lifecycle rule backs it up. */
  async #deleteUpload() {
    try {
      await this.#deps.storage.delete('uploads', assetUploadKey(this.#row.id), {
        signal: this.#signal,
      })
    } catch (error) {
      this.#line.uploadDelete = storageFailureFields(error)
    }
  }

  /** Ends the claim so a retry need not wait for it. Best effort: the claim expires anyway. */
  async #releaseClaim() {
    const until = this.#row.confirmingUntil
    if (!until) return
    try {
      await this.#deps.assets.releaseClaim(this.#row.id, until)
    } catch {
      // The claim runs out after CONFIRM_LEASE_SECONDS.
    }
  }

  /** A storage call; its failure's fields go on the line before it propagates. */
  async #storageCall<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call()
    } catch (error) {
      if (!(error instanceof ObjectTooLargeError)) this.#line.storage = storageFailureFields(error)
      throw error
    }
  }
}

/** C1b: no row was claimed. Says why, from the row as it is. */
async function answerUnclaimed(
  id: string,
  ownerId: string,
  assets: ConfirmDeps['assets'],
  line: Partial<ConfirmLogLine>,
): Promise<AssetEntity> {
  const row = await assets.findOwned(id, ownerId)
  if (!row) throw new AssetNotFoundError()
  if (row.status === 'ready') {
    line.outcome = 'already-ready'
    return row
  }
  if (row.status === 'refused') {
    line.outcome = 'refused-again'
    throw storedRefusal(row.refusalReason)
  }
  if (row.createdAt.getTime() <= Date.now() - CONFIRM_WINDOW_SECONDS * 1000) {
    throw new AssetUploadExpiredError()
  }
  throw new AssetBusyError()
}

/**
 * Checks an uploaded image, re-encodes it into the images bucket, and marks the asset ready. Runs
 * with no enclosing transaction (`meta({ transaction: 'none' })`): each statement commits on its
 * own, and every write is conditional, so a retry, a racing confirm, and the cleanup are all safe.
 * docs/internal/uploads.md has the steps (C0 to C9) and what each failure leaves behind.
 */
export async function confirmAsset(
  input: ConfirmAssetInput,
  ownerId: string,
  deps: ConfirmDeps,
): Promise<AssetReadEntity> {
  const started = Date.now()
  const line: Partial<ConfirmLogLine> = {}
  // The deadline of every storage call, from the start, so the whole confirm stays inside it
  const signal = AbortSignal.timeout(CONFIRM_BUDGET_MS)

  try {
    if (!isStorageConfigured(deps.storage)) throw new StorageUnavailableError()

    // C0: a slot before the claim, so the claim's clock never runs while waiting
    const release = await deps.slots.acquire()
    let row: AssetEntity
    try {
      // C1
      const claimed = await deps.assets.claimForConfirm({
        id: input.id,
        ownerId,
        leaseSeconds: CONFIRM_LEASE_SECONDS,
        maxAgeSeconds: CONFIRM_WINDOW_SECONDS,
      })
      row = claimed
        ? await new Confirmation(claimed, deps, line, signal).run()
        : await answerUnclaimed(input.id, ownerId, deps.assets, line)
    } finally {
      release()
    }

    return AssetReadEntityMapper.fromReady(row, (key) => deps.storage.publicUrl(key))
  } catch (error) {
    line.outcome ??= outcomeOf(error)
    if (isConfirmFailure(error)) line.reason = error.reason
    if (error instanceof AssetNotAnImageError) {
      line.check = error.check
      line.operation = error.operation
    }
    throw error
  } finally {
    // C9
    line.outcome ??= 'fault'
    getLogger().info('asset confirm', { ...line, durationMs: Date.now() - started })
  }
}

/** `confirmAsset` with the request's repository and storage, and the process's image slots */
export function confirmAssetUseCase(input: ConfirmAssetInput, ownerId: string) {
  return Effect.gen(function* () {
    const assets = yield* AssetRepositoryDep
    const storage = yield* StorageDep
    return yield* fromAssetWork(
      () => confirmAsset(input, ownerId, { assets, storage, slots: imageSlots }),
      isConfirmFailure,
    )
  })
}
