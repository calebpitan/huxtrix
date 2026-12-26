import 'server-only'

import { TRPCError } from '@trpc/server'

import { forbidden, notFound, unauthorized } from 'next/navigation'

/** What a server-rendered route does with a refused in-process call. */
export type Refusal = 'unauthorized' | 'forbidden' | 'not-found' | 'failed'

export function classifyRefusal(error: unknown): Refusal {
  if (!(error instanceof TRPCError)) return 'failed'
  if (error.code === 'UNAUTHORIZED') return 'unauthorized'
  if (error.code === 'FORBIDDEN') return 'forbidden'
  if (error.code === 'NOT_FOUND') return 'not-found'
  return 'failed'
}

/**
 * The error a route throws for any other failure. Its message is fixed and it keeps no cause, so
 * nothing from the procedure (an echo of the input, a database message) reaches the error page or
 * its digest. The procedure has already logged the failure.
 */
export class ServerCallError extends Error {
  readonly code: string

  constructor(code: string) {
    super(`API call failed: ${code}`)
    this.name = 'ServerCallError'
    this.code = code
  }
}

/**
 * Turns a refused in-process call into the route's answer: the 401 page, the 403 page, the 404
 * page, or a
 * `ServerCallError` for the error boundary.
 */
export function routeRefusal(error: unknown): never {
  const refusal = classifyRefusal(error)
  if (refusal === 'unauthorized') unauthorized()
  if (refusal === 'forbidden') forbidden()
  if (refusal === 'not-found') notFound()
  throw new ServerCallError(error instanceof TRPCError ? error.code : 'UNKNOWN')
}
