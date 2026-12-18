'use client'

import React from 'react'

import { getLogger } from '@hux/logger'
import type { QueryClient } from '@tanstack/react-query'
import { QueryClientProvider } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink, loggerLink } from '@trpc/client'
import { createTRPCContext } from '@trpc/tanstack-react-query'

import superjson from 'superjson'

import { TRPC_MAX_BATCH_SIZE } from '../limits'
import type { AppRouter } from '../server/routers/app'
import { makeQueryClient } from './query-client'

export const { TRPCProvider, useTRPC } = createTRPCContext<AppRouter>()

let browserQueryClient: QueryClient

/**
 * Where the browser sends API calls: a path on the page's own origin, never a host. The server
 * mounts the API at the same path, in two other places: the route folder `app/api/trpc/[trpc]` and
 * its `endpoint` in `apps/www/src/app/api/trpc/[trpc]/route.ts`.
 */
const TRPC_PATH = '/api/trpc'

function getQueryClient() {
  if (typeof window === 'undefined') {
    // Server: always make a new query client
    return makeQueryClient()
  }
  // Browser: make a new query client if we don't already have one
  // This is very important, so we don't re-make a new client if React
  // suspends during the initial render. This may not be needed if we
  // have a suspense boundary BELOW the creation of the query client
  if (!browserQueryClient) browserQueryClient = makeQueryClient()
  return browserQueryClient
}

export interface TRPCReactProviderProps {
  readonly children: React.ReactNode
}

/**
 * The app's tRPC client and React Query cache. It takes no address: rendered by a Server
 * Component, any address passed in would be the server's own, not the one the page was loaded
 * from.
 */
export function TRPCReactProvider({ children }: TRPCReactProviderProps) {
  // NOTE: Avoid useState when initializing the query client if you don't
  //       have a suspense boundary between this and the code that may
  //       suspend because React will throw away the client on the initial
  //       render if it suspends and there is no boundary
  const queryClient = getQueryClient()
  const [trpcClient] = React.useState(() =>
    createTRPCClient<AppRouter>({
      links: [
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
        httpBatchLink({
          transformer: superjson,
          url: TRPC_PATH,
          // The server refuses a larger batch; the link splits one instead.
          maxItems: TRPC_MAX_BATCH_SIZE,
        }),
      ],
    }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
      </TRPCProvider>
    </QueryClientProvider>
  )
}
