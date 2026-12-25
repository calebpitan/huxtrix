import { MultipleResultsFoundError, NoResultFoundError } from '@hux/datasource'
import { TRPCError } from '@trpc/server'

import { type Cause, isCause, isFailReason } from 'effect/Cause'

import { mapAssetEffectError } from './errors/asset/mapError'
import { mapDraftEffectError } from './errors/draft/mapError'
import { mapPostEffectError } from './errors/post/mapError'
import { mapUserEffectError } from './errors/user/mapError'

/**
 * A typed failure that no domain mapper knows. Its message never reaches the client: a plain
 * `Error` may be a driver error, whose message holds the statement and its parameters. The error
 * stays as `cause`, which tRPC never sends, so the failure line can still name its class and code.
 */
function mapGenericError(error: unknown): TRPCError {
  if (error instanceof NoResultFoundError) {
    return new TRPCError({ code: 'NOT_FOUND', message: 'Not found', cause: error })
  }

  if (error instanceof MultipleResultsFoundError) {
    return new TRPCError({ code: 'CONFLICT', message: 'Conflict', cause: error })
  }

  return new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Unknown error', cause: error })
}

const effectCauseKey = Symbol.for('@hux/trpc/effect-cause')

/** The Effect cause a server fault was mapped from, for the failure line. Never sent. */
export function readEffectCause(error: unknown): Cause<unknown> | undefined {
  if (typeof error !== 'object' || error === null || !(effectCauseKey in error)) return undefined
  const value = (error as { [effectCauseKey]?: unknown })[effectCauseKey]
  return isCause(value) ? value : undefined
}

function withEffectCause(error: TRPCError, cause: Cause<unknown>): TRPCError {
  Object.defineProperty(error, effectCauseKey, { value: cause })
  return error
}

export function mapEffectError(cause: Cause<unknown>): TRPCError {
  // Only a lone typed failure maps to its own code. A defect, an interruption, or several reasons
  // together are a server fault.
  const [reason, ...rest] = cause.reasons
  if (reason !== undefined && rest.length === 0 && isFailReason(reason)) {
    return (
      mapUserEffectError(reason.error) ??
      mapDraftEffectError(reason.error) ??
      mapAssetEffectError(reason.error) ??
      mapPostEffectError(reason.error) ??
      mapGenericError(reason.error)
    )
  }

  return withEffectCause(
    new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Unknown error',
    }),
    cause,
  )
}
