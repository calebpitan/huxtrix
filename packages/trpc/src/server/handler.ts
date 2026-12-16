import { Database } from '@hux/datasource'
import { AnyTRPCRouter } from '@trpc/server'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'

import type { TRPCSessionFn } from './createContext'
import { createTRPCRuntime } from './createRuntime'
import { createTRPCContext, logTRPCHandlerError } from './trpc'

export interface CreateTRPCFetchHandlerOptions<TRouter extends AnyTRPCRouter> {
  /** The path the handler is mounted on, such as `/api/trpc`. */
  endpoint: string
  router: TRouter
  /** The root database handle. */
  database: Database
  /** Reads the session of the request being handled. */
  auth: TRPCSessionFn
}

/**
 * Builds the fetch handler that serves tRPC requests over HTTP.
 *
 * The runtime is built once per handler and lives as long as it: it holds only the root database
 * handle, the session reader, and the logger, none of which is per request. The request opens no
 * transaction; each mutation opens its own in `publicProcedure`.
 */
export function createTRPCFetchHandler<TRouter extends AnyTRPCRouter>(
  options: CreateTRPCFetchHandlerOptions<TRouter>,
) {
  const { endpoint, router, database, auth } = options
  const runtime = createTRPCRuntime({ database, auth })
  const contextFactory = runtime.runPromise(createTRPCContext)

  return async function handleTRPCRequest(req: Request) {
    const createContext = await contextFactory

    return await fetchRequestHandler({
      endpoint,
      req,
      router,
      createContext: (opts) => createContext({ runtime, ...opts }),
      onError: (opts) => {
        logTRPCHandlerError(opts.error, { path: opts.path, type: opts.type })
      },
    })
  }
}
