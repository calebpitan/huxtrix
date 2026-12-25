import { Data } from 'effect'

import type { ErrorReason, PublishProblem } from '../reasons'

export interface PostNotPublishableArgs {
  /** Every problem found, each once, in the order publish checks: codes only, never content. */
  problems: readonly PublishProblem[]
}

/**
 * Publish found the draft not ready: nothing was written and the draft is as it was. The answer
 * carries every problem at once (`data.problems`), each naming its field, so the app can show
 * each beside its field.
 */
export class PostNotPublishableError extends Data.TaggedError(
  'PostNotPublishableError',
)<PostNotPublishableArgs> {
  readonly reason: ErrorReason = 'post-not-publishable'

  readonly message = 'This draft is not ready to publish.'
}
