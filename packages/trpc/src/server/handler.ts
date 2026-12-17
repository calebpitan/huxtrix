import { DatabaseSession } from '@hux/datasource'
import { AnyTRPCRouter } from '@trpc/server'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'

import { Effect } from 'effect'

import { TRPC_MAX_BATCH_SIZE } from '../limits'
import type { Storage } from '../services/storage/types'
import type { TRPCSessionFn } from './createContext'
import { createTRPCRuntime } from './createRuntime'
import { REQUEST_MAX_BYTES, limitRequestBody } from './requestLimit'
import { createTRPCContext, logTRPCHandlerError } from './trpc'

export interface CreateTRPCFetchHandlerOptions<TRouter extends AnyTRPCRouter> {
  /** The path the handler is mounted on, such as `/api/trpc`. */
  endpoint: string
  router: TRouter
  /** What each mutation opens its transaction on: the root database in the app. */
  database: DatabaseSession
  /** Reads the session of the request being handled. */
  auth: TRPCSessionFn
  /** Object storage for uploads and images. Without it, every storage call fails. */
  storage?: Storage
}

type CreateContext = Effect.Success<typeof createTRPCContext>

/**
 * Builds the fetch handler that serves tRPC requests over HTTP.
 *
 * The runtime is built once per handler and lives as long as it: it holds only the database
 * handle, the session reader, the storage, and the logger, none of which is per request. The context factory is
 * made on the first request and kept once it has resolved; if making it fails, the next request
 * tries again. The request opens no transaction; each mutation opens its own in `publicProcedure`.
 *
 * Two limits apply before tRPC reads a call: the body is capped at `REQUEST_MAX_BYTES`, and a
 * batch may hold at most `TRPC_MAX_BATCH_SIZE` calls (a larger one is refused whole, and none of
 * its calls runs).
 */
export function createTRPCFetchHandler<TRouter extends AnyTRPCRouter>(
  options: CreateTRPCFetchHandlerOptions<TRouter>,
) {
  const { endpoint, router, database, auth, storage } = options
  const runtime = createTRPCRuntime({ database, auth, storage })
  let contextFactory: Promise<CreateContext> | undefined

  const getCreateContext = () => {
    contextFactory ??= runtime.runPromise(createTRPCContext).catch((error: unknown) => {
      contextFactory = undefined
      throw error
    })
    return contextFactory
  }

  return async function handleTRPCRequest(req: Request) {
    const createContext = await getCreateContext()

    return await fetchRequestHandler({
      endpoint,
      req: limitRequestBody(req, REQUEST_MAX_BYTES),
      router,
      maxBatchSize: TRPC_MAX_BATCH_SIZE,
      createContext: (opts) => createContext({ runtime, ...opts }),
      onError: (opts) => {
        logTRPCHandlerError(opts.error, { path: opts.path, type: opts.type })
      },
    })
  }
}
