import { TRPCError } from '@trpc/server'

import { PostMembersOnlyError } from './members-only'
import { PostNotFoundError } from './not-found'

/** The tRPC error for a post failure, with the tagged error as its cause, or `undefined`. */
export function mapPostEffectError(error: unknown): TRPCError | undefined {
  if (error instanceof PostNotFoundError) {
    return new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error })
  }

  if (error instanceof PostMembersOnlyError) {
    return new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error })
  }
}
