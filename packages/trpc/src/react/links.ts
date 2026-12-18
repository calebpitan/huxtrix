import { createTRPCClient, httpLink } from '@trpc/client'

import superjson from 'superjson'

import type { AppRouter } from '../server/routers/app'

/**
 * Where the browser sends API calls: a path on the page's own origin, never a host. The server
 * mounts the API at the same path, in two other places: the route folder `app/api/trpc/[trpc]` and
 * its `endpoint` in `apps/www/src/app/api/trpc/[trpc]/route.ts`.
 */
export const TRPC_PATH = '/api/trpc'

/**
 * The options every client of the app's API is built from: the address, the transformer, and the
 * headers. The main client and the upload client both start here, so they cannot drift apart.
 */
export function apiLinkOptions() {
  return {
    url: TRPC_PATH,
    transformer: superjson,
    headers: (): Record<string, string> => ({}),
  }
}

/**
 * The client for image uploads: one HTTP request per call, never a batch. The server refuses a
 * batched `asset.confirm`, and in a batch one slow confirm would hold every other answer. Once
 * #71's `splitLink` lands this may become a second condition there.
 */
export function createUploadClient() {
  return createTRPCClient<AppRouter>({ links: [httpLink(apiLinkOptions())] })
}

export type UploadClient = ReturnType<typeof createUploadClient>
