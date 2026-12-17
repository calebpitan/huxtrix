import 'server-only'

import { type Storage, createR2Storage, r2Endpoint } from '@hux/trpc'

import { readStorageConfig } from '@/lib/config/storage'

let storage: Storage | null | undefined

/**
 * The app's object storage, built on first use from the `R2_*` variables and `IMAGES_BASE_URL`,
 * or `undefined` when none is set: the tRPC runtime then uses its unconfigured storage, and the
 * upload calls answer `storage-unavailable`. A partial set throws, naming what is missing.
 */
export function getStorage(): Storage | undefined {
  if (storage === undefined) {
    const config = readStorageConfig(process.env, r2Endpoint)
    storage = config ? createR2Storage(config) : null
  }
  return storage ?? undefined
}
