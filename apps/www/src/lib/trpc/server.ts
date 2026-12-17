import 'server-only'

import { cache } from 'react'

import { type ServerTRPC, createServerTRPC } from '@hux/trpc'

import { getSession } from '@/lib/auth/server'

import { trpcDependencies } from './dependencies'

let server: ServerTRPC | undefined

// Built on the first call rather than at import, as the route builds its handler.
const forRequest = () => {
  server ??= createServerTRPC({ ...trpcDependencies(), auth: getSession })
  return server.forRequest()
}

/**
 * The API called in process, as the visitor of the request being rendered: `caller` for data the
 * server renders, `trpc` and `queryClient` to prefetch for the browser. One object per request,
 * through React's `cache`, and it reads the session once.
 *
 * A refusal is a `TRPCError` with no `data.reason` (the error formatter is HTTP only): answer it
 * with `routeRefusal`, or read the reason with `errorReasonOf`.
 */
export const getServerTRPC = cache(forRequest)
