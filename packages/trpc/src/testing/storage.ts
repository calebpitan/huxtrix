import { randomBytes } from 'node:crypto'

import { ObjectTooLargeError, StorageRequestError } from '../services/storage/errors'
import { assertKey, normaliseBaseUrl, publicUrlFor } from '../services/storage/keys'
import type {
  Bucket,
  SignedUpload,
  Storage,
  StorageOperation,
  StoredObject,
} from '../services/storage/types'

interface MemoryObject {
  body: Uint8Array
  contentType: string | undefined
  cacheControl: string | undefined
}

interface PendingSignature {
  bucket: Bucket
  key: string
  contentType: string
  byteSize: number
  expiresAt: Date
}

export interface MemoryStorageOptions {
  /** The image host the public URLs use. Defaults to `https://images.test`. */
  imagesBaseUrl?: string
  /**
   * The clock uploads are signed with. `putSigned` checks expiry against the real clock, as R2
   * does, so signing in the past gives an expired upload.
   */
  now?: () => Date
}

/**
 * The in-memory storage tests use, with the browser's side and a few test hooks added. It keeps
 * the rules the R2 contract suite checks: a signed PUT binds the content type, the byte size, and
 * expiry, and a refused PUT stores nothing.
 */
export interface MemoryStorage extends Storage {
  /**
   * What the browser does with a signed upload: PUT `body` with `contentType`. Answers with the
   * HTTP status R2 would give: 200, or 403 when the signature does not match or has expired.
   */
  putSigned(url: string, body: Uint8Array, contentType: string): number
  /** Stores an object directly, as if it had been uploaded. */
  seed(bucket: Bucket, key: string, body: Uint8Array, contentType?: string): void
  /** The keys in a bucket, sorted */
  keys(bucket: Bucket): string[]
  /** Makes the next `count` calls of `operation` fail as a storage outage would. */
  failNext(operation: StorageOperation, count?: number): void
}

export function createMemoryStorage(options: MemoryStorageOptions = {}): MemoryStorage {
  const now = options.now ?? (() => new Date())
  const imagesBase = normaliseBaseUrl(options.imagesBaseUrl ?? 'https://images.test')
  const buckets: Record<Bucket, Map<string, MemoryObject>> = {
    uploads: new Map(),
    images: new Map(),
  }
  const signatures = new Map<string, PendingSignature>()
  const failures = new Map<StorageOperation, number>()

  const failIfAsked = (operation: StorageOperation) => {
    const left = failures.get(operation) ?? 0
    if (left > 0) {
      failures.set(operation, left - 1)
      throw new StorageRequestError(operation, { kind: 'status', status: 503 })
    }
  }

  // Every call yields once before it acts, as a network call would, so a test sees the same
  // interleaving it would against R2.
  const yieldOnce = () => new Promise<void>((resolve) => setImmediate(resolve))

  const abortIfAsked = (operation: StorageOperation, signal: AbortSignal | undefined) => {
    if (signal?.aborted) throw new StorageRequestError(operation, { kind: 'aborted' })
  }

  return {
    async signUpload(input) {
      await yieldOnce()
      const token = randomBytes(16).toString('hex')
      const expiresAt = new Date(now().getTime() + input.expiresInSeconds * 1000)
      signatures.set(token, {
        bucket: 'uploads',
        key: assertKey(input.key),
        contentType: input.contentType,
        byteSize: input.byteSize,
        expiresAt,
      })
      const signed: SignedUpload = {
        url: `memory://uploads/${input.key}?signature=${token}`,
        headers: { 'content-type': input.contentType },
        expiresAt,
      }
      return signed
    },

    putSigned(url, body, contentType) {
      const token = new URL(url).searchParams.get('signature') ?? ''
      const signature = signatures.get(token)
      if (
        signature?.contentType !== contentType ||
        signature.byteSize !== body.byteLength ||
        Date.now() >= signature.expiresAt.getTime()
      ) {
        return 403
      }
      buckets[signature.bucket].set(signature.key, {
        body: body.slice(),
        contentType,
        cacheControl: undefined,
      })
      return 200
    },

    seed(bucket, key, body, contentType) {
      buckets[bucket].set(assertKey(key), {
        body: body.slice(),
        contentType,
        cacheControl: undefined,
      })
    },

    keys(bucket) {
      return [...buckets[bucket].keys()].sort()
    },

    failNext(operation, count = 1) {
      failures.set(operation, count)
    },

    async head(bucket, key, callOptions) {
      await yieldOnce()
      abortIfAsked('head', callOptions?.signal)
      failIfAsked('head')
      const object = buckets[bucket].get(assertKey(key))
      const result: StoredObject | null = object
        ? {
            byteSize: object.body.byteLength,
            contentType: object.contentType,
            cacheControl: object.cacheControl,
          }
        : null
      return result
    },

    async read(bucket, key, maxBytes, callOptions) {
      await yieldOnce()
      abortIfAsked('read', callOptions?.signal)
      failIfAsked('read')
      const object = buckets[bucket].get(assertKey(key))
      if (!object) return null
      if (object.body.byteLength > maxBytes) throw new ObjectTooLargeError(maxBytes)
      return object.body.slice()
    },

    async write(bucket, key, body, metadata, callOptions) {
      await yieldOnce()
      abortIfAsked('write', callOptions?.signal)
      failIfAsked('write')
      buckets[bucket].set(assertKey(key), {
        body: body.slice(),
        contentType: metadata.contentType,
        cacheControl: metadata.cacheControl,
      })
    },

    async delete(bucket, key, callOptions) {
      await yieldOnce()
      abortIfAsked('delete', callOptions?.signal)
      failIfAsked('delete')
      buckets[bucket].delete(assertKey(key))
    },

    publicUrl(key) {
      return publicUrlFor(imagesBase, key)
    },
  }
}
