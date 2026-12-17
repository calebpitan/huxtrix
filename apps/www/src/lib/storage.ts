import 'server-only'

import { type Storage, createR2Storage } from '@hux/trpc'

import { storageConfig } from '@/lib/config/storage'

const storage = storageConfig ? createR2Storage(storageConfig) : undefined

/**
 * The app's object storage, from the configuration read at import, or `undefined` when none is
 * set: the tRPC runtime then uses its unconfigured storage, and the upload calls answer
 * `storage-unavailable`. Never throws: a partial configuration has already failed the import.
 */
export function getStorage(): Storage | undefined {
  return storage
}
