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

/** Builds the fetch handler that serves tRPC requests over HTTP. */
export function createTRPCFetchHandler<TRouter extends AnyTRPCRouter>(
  options: CreateTRPCFetchHandlerOptions<TRouter>,
) {
  const { endpoint, router, database, auth } = options

  return async function handleTRPCRequest(req: Request) {
    return await database.transaction(async (tx) => {
      const runtime = createTRPCRuntime({ session: tx, auth })
      const createContext = await runtime.runPromise(createTRPCContext)

      return await fetchRequestHandler({
        endpoint,
        req,
        router,
        createContext: (opts) => createContext({ runtime, ...opts }),
        onError: (opts) => {
          logTRPCHandlerError(opts.error, { path: opts.path, type: opts.type })
        },
      })
    })
  }
}
