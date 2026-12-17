import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * An input is nested deeper than the transformer reads. Thrown while tRPC decodes the input,
 * before superjson copies it recursively, so it is a 400 and never a stack overflow.
 */
export class InputTooDeepError extends Data.TaggedError('InputTooDeepError') {
  readonly reason: ErrorReason = 'input-too-deep'
  readonly message = 'This request is nested too deeply.'
}
