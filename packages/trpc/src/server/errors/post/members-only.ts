import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

/**
 * The post is for the members of its space, and the viewer is not its author. It carries nothing
 * of the post: no title, no address, no id.
 */
export class PostMembersOnlyError extends Data.TaggedError('PostMembersOnlyError') {
  readonly reason: ErrorReason = 'post-members-only'

  readonly message = 'This post is for members of its space.'
}
