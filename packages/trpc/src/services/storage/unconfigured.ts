import { StorageNotConfiguredError } from './errors'
import type { Storage } from './types'

const refuse = () => Promise.reject(new StorageNotConfiguredError())

/**
 * The storage of a runtime built without one, as in local development with no bucket: every call
 * fails with `StorageNotConfiguredError`, and nothing else in the app is affected.
 */
export const unconfiguredStorage: Storage = {
  signUpload: refuse,
  head: refuse,
  read: refuse,
  write: refuse,
  delete: refuse,
  publicUrl: () => {
    throw new StorageNotConfiguredError()
  },
}

/** False for the storage of a runtime built without one */
export function isStorageConfigured(storage: Storage): boolean {
  return storage !== unconfiguredStorage
}
