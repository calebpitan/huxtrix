import { TRPCError } from '@trpc/server'

import { DraftNotFoundError } from './not-found'

/** The tRPC error for a draft failure, with the tagged error as its cause, or `undefined`. */
export function mapDraftEffectError(error: unknown): TRPCError | undefined {
  if (error instanceof DraftNotFoundError) {
    return new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error })
  }
}
