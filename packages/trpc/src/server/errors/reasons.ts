/**
 * Every reason a tagged error can carry, in one list. The client reads it as `error.data.reason`
 * and switches on it, so a reason is stable: rename the class or change its message freely, but
 * change a reason only together with every client that reads it.
 *
 * A new tagged error class adds its reason here and declares it as `readonly reason`.
 * `reasons.test.ts` checks that every exported error class has a reason from this list, and that
 * no two classes share one.
 *
 * One reason per line, grouped under a comment per domain, so reasons added on different branches
 * merge without conflict.
 */
export const ERROR_REASONS = [
  // draft
  'draft-body-invalid',
  'draft-body-too-deep',
  'draft-image-not-usable',
  'draft-limit-reached',
  'draft-not-found',
  'draft-published',
  'draft-space-not-found',
  'draft-too-large',
  // post
  'post-members-only',
  'post-not-found',
  // request
  'input-too-deep',
  'request-too-large',
  // user
  'user-exists',
  'user-not-found',
  // asset
  'asset-not-an-image',
  'asset-type-mismatch',
  'asset-too-large',
  'asset-too-many-pixels',
  'asset-too-wide-or-tall',
  'asset-too-many-frames',
  'asset-animation-too-large',
  'asset-busy',
  'asset-processing-timeout',
  'asset-type-not-allowed',
  'asset-upload-missing',
  'asset-upload-expired',
  'asset-confirm-batched',
  'asset-not-found',
  'upload-limit-reached',
  'storage-unavailable',
] as const

export type ErrorReason = (typeof ERROR_REASONS)[number]

const known = new Set<string>(ERROR_REASONS)

export function isErrorReason(value: unknown): value is ErrorReason {
  return typeof value === 'string' && known.has(value)
}

/**
 * The reason of a failed call: the `reason` of the tagged error that caused it, or `null` for
 * anything untagged (a defect, invalid input, a refused session, an unknown error).
 */
export function errorReasonOf(error: unknown): ErrorReason | null {
  if (typeof error !== 'object' || error === null || !('cause' in error)) return null
  const cause = error.cause
  if (typeof cause !== 'object' || cause === null || !('reason' in cause)) return null
  return isErrorReason(cause.reason) ? cause.reason : null
}
