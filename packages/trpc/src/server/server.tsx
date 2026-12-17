import 'server-only'

import { cache } from 'react'

import { getLogger } from '@hux/logger'
import type { QueryClient } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink, loggerLink } from '@trpc/client'
import { AnyRouter } from '@trpc/server'
import { type TRPCOptionsProxy, createTRPCOptionsProxy } from '@trpc/tanstack-react-query'

import { Effect } from 'effect'
import superjson from 'superjson'

import { makeQueryClient } from '../react/query-client'
import type { Context, TRPCSessionFn } from './createContext'
import { type TRPCRuntimeDependencies, createTRPCRuntime } from './createRuntime'
import { type AppRouter, appRouter } from './routers/app'
import { createCallerFactory, createTRPCContextInner } from './trpc'

export interface ServerTRPCOptions extends TRPCRuntimeDependencies {
  /** Reads the visitor's session. Called at most once per request object. */
  auth: TRPCSessionFn
}

const createAppCaller = createCallerFactory(appRouter)

/**
 * One request's view of the API, as that request's visitor. Make one per request and never share
 * it: everything in it is bound to the one session it reads.
 */
export interface RequestTRPC {
  /** Calls a procedure and returns its result, for data the server renders itself. */
  caller: ReturnType<typeof createAppCaller>
  /** Query options and keys, the same as the browser's, for prefetching into `queryClient`. */
  trpc: TRPCOptionsProxy<AppRouter>
  /** This request's query client: prefetch into it, then dehydrate it for the browser. */
  queryClient: QueryClient
  /**
   * The context every call of this object runs with, built on first use. For a caller of a router
   * other than `appRouter` (a test's own procedures): `createCallerFactory(router)(getContext)`.
   */
  getContext: () => Promise<Context>
}

export interface ServerTRPC {
  /** A new request object. The app wraps this in React's `cache`, so each request gets one. */
  forRequest: () => RequestTRPC
  /** Disposes the runtime. The app never does; a test registers it with `onTestFinished`. */
  dispose: () => Promise<void>
}

type CreateInnerContext = Effect.Success<typeof createTRPCContextInner>

/**
 * The API called in process, for Server Components. Build it once per process, as the route builds
 * its handler: the runtime holds the database handle, the session reader and the logger, and
 * nothing of any visitor.
 *
 * Each request object reads the session once, on its first call, and every call it makes runs
 * through the same procedure chain as a call over HTTP: the session check, the transaction of a
 * mutation, input and output validation, the error mapping, and the log lines. What it skips is the
 * HTTP layer only: the request guards, the transformer, and the error formatter (see
 * `docs/internal/api.md`).
 */
export function createServerTRPC(options: ServerTRPCOptions): ServerTRPC {
  const { auth, ...dependencies } = options
  const runtime = createTRPCRuntime({ ...dependencies, auth })
  let contextFactory: Promise<CreateInnerContext> | undefined

  const getCreateContext = () => {
    contextFactory ??= runtime.runPromise(createTRPCContextInner).catch((error: unknown) => {
      contextFactory = undefined
      throw error
    })
    return contextFactory
  }

  function forRequest(): RequestTRPC {
    let context: Promise<Context> | undefined

    const getContext = () => {
      context ??= Promise.all([auth(), getCreateContext()]).then(([session, createContext]) =>
        createContext({ session, runtime }),
      )
      return context
    }

    const queryClient = makeQueryClient()

    return {
      caller: createAppCaller(getContext),
      trpc: createTRPCOptionsProxy<AppRouter>({ router: appRouter, ctx: getContext, queryClient }),
      queryClient,
      getContext,
    }
  }

  return { forRequest, dispose: () => runtime.dispose() }
}

// The HTTP loopback below stays until the app calls the API in process.

/** The request's query client for the loopback client. */
export const getQueryClient = cache(makeQueryClient)

/**
 * Configuration options for creating tRPC instances
 */
export interface TRPCConfig {
  /** The URL for external tRPC server calls */
  externalUrl?: string
  /** Optional headers for external requests */
  headers?: () => Record<string, string>
}

/** Creates an external tRPC client for cross-server communication. */
export function createExternalTRPC<Router extends AnyRouter>(
  config: Required<Pick<TRPCConfig, 'externalUrl'>> & Pick<TRPCConfig, 'headers'>,
) {
  return createTRPCOptionsProxy<Router>({
    client: createTRPCClient<AnyRouter>({
      links: [
        loggerLink({
          enabled: () => process.env.NODE_ENV === 'development',
          logger(event) {
            const log = getLogger()
            const fields = { path: event.path, type: event.type, direction: event.direction }
            if (event.direction === 'down' && event.result instanceof Error) {
              log.error('external tRPC request failed', event.result, fields)
              return
            }
            log.debug('external tRPC request', {
              ...fields,
              elapsedMs: event.direction === 'down' ? event.elapsedMs : undefined,
            })
          },
        }),
        httpBatchLink({
          url: config.externalUrl,
          transformer: superjson,
          headers: config.headers ?? (() => ({})),
        }),
      ],
    }),
    queryClient: getQueryClient,
  })
}
