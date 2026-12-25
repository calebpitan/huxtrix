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
  'post-not-publishable',
  'publish-conflict',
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

/**
 * What a `post-not-publishable` answer can say is wrong, one code per rule. These are not error
 * reasons: one error carries any number of them, in `data.problems`. Stable as reasons are: the app
 * switches on them to pick each problem's text. One per line, so lists grown on two branches merge.
 */
export const PUBLISH_PROBLEMS = [
  // the author
  'author-no-username',
  // the title
  'title-missing',
  // the space
  'space-missing',
  'space-not-found',
  // the tags
  'tags-too-many',
  // the images: the cover, the gallery and the body's
  'image-not-usable',
  'image-uploading',
  'media-too-many',
  'article-has-gallery',
  'body-too-many-images',
  // the body
  'body-empty',
  'body-unreadable',
  'body-unsupported-block',
  'body-has-suggestions',
  'body-link-invalid',
  'body-too-deep',
  'body-too-long',
  'body-equation-too-long',
  'body-too-many-equations',
  'post-too-long',
  'post-body-not-short',
] as const

export type PublishProblemReason = (typeof PUBLISH_PROBLEMS)[number]

/** The part of the draft a problem is about, for the app to show the problem beside. */
export const PUBLISH_FIELDS = [
  'author',
  'title',
  'space',
  'tags',
  'cover',
  'media',
  'body',
] as const

export type PublishField = (typeof PUBLISH_FIELDS)[number]

/**
 * The block a `body-unsupported-block` problem names. A closed list: a stored type string is
 * never echoed back. The same list as `UNSUPPORTED_BLOCKS` in `@hux/content`, which a test keeps.
 */
export const PUBLISH_BLOCKS = [
  'toggle',
  'callout',
  'toc',
  'columns',
  'date',
  'list',
  'table',
  'embed',
  'heading',
  'other',
] as const

export type PublishBlock = (typeof PUBLISH_BLOCKS)[number]

/** One thing that keeps a draft from publishing. */
export interface PublishProblem {
  field: PublishField
  reason: PublishProblemReason
  block?: PublishBlock
}

/** The most problems one answer carries, after repeats are removed. */
export const PUBLISH_PROBLEM_LIMIT = 50

const problemReasons = new Set<string>(PUBLISH_PROBLEMS)
const problemFields = new Set<string>(PUBLISH_FIELDS)
const problemBlocks = new Set<string>(PUBLISH_BLOCKS)

/** The problem as the client may see it: its three codes, each from its list, or null. */
function knownProblem(value: unknown): PublishProblem | null {
  if (typeof value !== 'object' || value === null) return null
  const { field, reason, block } = value as Record<string, unknown>
  if (typeof field !== 'string' || !problemFields.has(field)) return null
  if (typeof reason !== 'string' || !problemReasons.has(reason)) return null
  if (block !== undefined && (typeof block !== 'string' || !problemBlocks.has(block))) return null
  const problem: PublishProblem = {
    field: field as PublishField,
    reason: reason as PublishProblemReason,
  }
  if (block !== undefined) problem.block = block as PublishBlock
  return problem
}

/**
 * The problems of a failed publish, for `data.problems`: read only from a cause whose reason is
 * `post-not-publishable`, each kept only when every code is on its list, each `{ field, reason,
 * block }` once, in the order publish found them, at most {@link PUBLISH_PROBLEM_LIMIT}. `null`
 * for every other failure.
 */
export function publishProblemsOf(error: unknown): PublishProblem[] | null {
  if (typeof error !== 'object' || error === null || !('cause' in error)) return null
  const cause = error.cause
  if (typeof cause !== 'object' || cause === null) return null
  if (!('reason' in cause) || cause.reason !== 'post-not-publishable') return null
  if (!('problems' in cause) || !Array.isArray(cause.problems)) return null

  const seen = new Set<string>()
  const problems: PublishProblem[] = []
  for (const value of cause.problems as unknown[]) {
    const problem = knownProblem(value)
    if (!problem) continue
    const key = `${problem.field} ${problem.reason} ${problem.block ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    problems.push(problem)
    if (problems.length === PUBLISH_PROBLEM_LIMIT) break
  }
  return problems
}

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
