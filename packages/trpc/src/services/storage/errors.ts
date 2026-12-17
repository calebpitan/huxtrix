import type { StorageOperation } from './types'

export type StorageFailureKind = 'status' | 'timeout' | 'network' | 'aborted'

/**
 * A storage call that did not succeed after its retries. The message names the operation and what
 * went wrong, never a bucket, key, or URL, so it is safe to log. The original error is not kept as
 * a cause: a network error can carry its own `reason` and address. Only its `code` is kept.
 */
export class StorageRequestError extends Error {
  override name = 'StorageRequestError'
  readonly operation: StorageOperation
  readonly kind: StorageFailureKind
  readonly status: number | undefined
  readonly code: string | undefined

  constructor(
    operation: StorageOperation,
    failure: { kind: StorageFailureKind; status?: number; code?: string },
  ) {
    const detail = failure.status === undefined ? failure.kind : `${failure.kind} ${failure.status}`
    super(`Storage ${operation} failed: ${detail}`)
    this.operation = operation
    this.kind = failure.kind
    this.status = failure.status
    this.code = failure.code
  }
}

/** A read that went past its byte cap. The rest of the object was not read. */
export class ObjectTooLargeError extends Error {
  override name = 'ObjectTooLargeError'
  readonly maxBytes: number

  constructor(maxBytes: number) {
    super(`Object is larger than ${maxBytes} bytes`)
    this.maxBytes = maxBytes
  }
}

/** A key the storage refuses to address: empty, absolute, with `..`, or with odd characters. */
export class InvalidKeyError extends Error {
  override name = 'InvalidKeyError'

  constructor() {
    super('Invalid storage key')
  }
}

/** A storage call on a runtime built without storage: the app has no bucket configured. */
export class StorageNotConfiguredError extends Error {
  override name = 'StorageNotConfiguredError'

  constructor() {
    super('No object storage is configured')
  }
}
