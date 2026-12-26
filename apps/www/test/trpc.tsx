import type { ReactNode } from 'react'

import type { AppRouter } from '@hux/trpc'
import { TRPCProvider } from '@hux/trpc/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TRPCClientError, type TRPCLink, createTRPCClient } from '@trpc/client'
import { observable } from '@trpc/server/observable'

/** One call the code under test sent, held until the test answers it. */
export interface PendingTRPCCall {
  /** The procedure, such as `tag.suggest` */
  path: string
  input: unknown
  /** Answers the call with `data`, as the server would after decoding */
  resolve: (data: unknown) => void
  /**
   * Fails the call, as a network or server error would. With `data`, as the server's error
   * formatter answers a refusal (`{ code, httpStatus, reason }`); without, as a network failure.
   */
  reject: (message?: string, data?: Record<string, unknown>) => void
}

export interface TestTRPC {
  /** Every call sent so far, in order. Answered calls stay in the list. */
  calls: PendingTRPCCall[]
  /** The calls sent to one procedure */
  callsTo: (path: string) => PendingTRPCCall[]
  queryClient: QueryClient
  /** Pass to `render` or `renderHook` as `wrapper` */
  wrapper: (props: { children: ReactNode }) => ReactNode
}

/**
 * The app's tRPC and React Query providers, with a client whose only link hands each call to the
 * test. Nothing reaches a network: the test resolves or rejects each call, in any order, which is
 * how a race between two requests is tested. Queries do not retry, so a rejected call fails at
 * once.
 */
export interface TestTRPCOptions {
  /**
   * The query client to use. The default does not retry and never collects; pass the app's
   * `makeQueryClient()` to hydrate a server's dehydrated state as the browser does.
   */
  queryClient?: QueryClient
}

export function createTestTRPC({ queryClient: given }: TestTRPCOptions = {}): TestTRPC {
  const calls: PendingTRPCCall[] = []

  const link: TRPCLink<AppRouter> = () => {
    return ({ op }) =>
      observable((observer) => {
        let settled = false
        calls.push({
          path: op.path,
          input: op.input,
          resolve(data) {
            if (settled) return
            settled = true
            observer.next({ result: { type: 'data', data } })
            observer.complete()
          },
          reject(message = 'The test failed this call', data) {
            if (settled) return
            settled = true
            observer.error(
              data
                ? TRPCClientError.from({ error: { message, code: -32600, data } })
                : TRPCClientError.from(new Error(message)),
            )
          },
        })
        return () => {
          settled = true
        }
      })
  }

  const queryClient =
    given ??
    new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    })
  const client = createTRPCClient<AppRouter>({ links: [link] })

  function TestTRPCWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={client} queryClient={queryClient}>
          {children}
        </TRPCProvider>
      </QueryClientProvider>
    )
  }

  return {
    calls,
    callsTo: (path) => calls.filter((call) => call.path === path),
    queryClient,
    wrapper: TestTRPCWrapper,
  }
}
