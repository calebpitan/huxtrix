import { getLogger } from '@hux/logger'
import {
  type TRPCLink,
  createTRPCClient,
  httpBatchLink,
  httpLink,
  loggerLink,
  splitLink,
} from '@trpc/client'

import superjson from 'superjson'

import { TRPC_MAX_BATCH_SIZE } from '../limits'
import type { AppRouter } from '../server/routers/app'
import { type FetchFunction, createKeepaliveFetch } from './keepalive'

/**
 * Where the browser sends API calls: a path on the page's own origin, never a host. The server
 * mounts the API at the same path, in two other places: the route folder `app/api/trpc/[trpc]` and
 * its `endpoint` in `apps/www/src/app/api/trpc/[trpc]/route.ts`.
 */
export const TRPC_PATH = '/api/trpc'

/**
 * The options every client of the app's API is built from: the address, the transformer, and the
 * headers. The app's links and the upload client both start here, so they cannot drift apart.
 */
export function apiLinkOptions() {
  return {
    url: TRPC_PATH,
    transformer: superjson,
    headers: (): Record<string, string> => ({}),
  }
}

export interface AppLinksOptions {
  /** The `fetch` both links call; the global one when left out */
  fetch?: FetchFunction
  /** The API's address; `TRPC_PATH` when left out */
  url?: string
}

/**
 * The app's links, one wire format for every call, built from `apiLinkOptions()`:
 *
 * - A call whose context has `keepalive: true` goes alone through `httpLink`, sent with
 *   `keepalive` within the page's budget (`createKeepaliveFetch`). Its body is superjson's
 *   `{"json": …}` and nothing more. Over the budget it fails with `KeepaliveBudgetError` as its
 *   cause, having sent nothing.
 * - Every other call goes through `httpBatchLink`, at most `TRPC_MAX_BATCH_SIZE` calls a request.
 */
export function createAppLinks(options: AppLinksOptions = {}): TRPCLink<AppRouter>[] {
  const base = { ...apiLinkOptions(), url: options.url ?? TRPC_PATH }

  return [
    loggerLink({
      enabled: () => process.env.NODE_ENV === 'development',
      logger(event) {
        const log = getLogger()
        const fields = { path: event.path, type: event.type, direction: event.direction }
        if (event.direction === 'down' && event.result instanceof Error) {
          log.error('tRPC client request failed', event.result, fields)
          return
        }
        log.debug('tRPC client request', {
          ...fields,
          elapsedMs: event.direction === 'down' ? event.elapsedMs : undefined,
        })
      },
    }),
    splitLink({
      condition: (op) => op.context.keepalive === true,
      true: httpLink({
        ...base,
        fetch: createKeepaliveFetch(options.fetch),
      }),
      false: httpBatchLink({
        ...base,
        // The server refuses a larger batch; the link splits one instead.
        maxItems: TRPC_MAX_BATCH_SIZE,
        ...(options.fetch ? { fetch: options.fetch } : {}),
      }),
    }),
  ]
}

/**
 * The client for image uploads: one HTTP request per call, never a batch, and no logger link. The
 * server refuses a batched `asset.confirm`, and in a batch one slow confirm would hold every other
 * answer.
 */
export function createUploadClient() {
  return createTRPCClient<AppRouter>({ links: [httpLink(apiLinkOptions())] })
}

export type UploadClient = ReturnType<typeof createUploadClient>
