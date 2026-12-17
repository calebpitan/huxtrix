import 'server-only'

import { makeQueryClient } from '@hux/trpc/react'
import { type DehydratedState, dehydrate } from '@tanstack/react-query'

import { getServerTRPC } from '@/lib/trpc/server'

/**
 * `space.list`, read in process and dehydrated under the key the browser's `useSpaces` reads, so a
 * loaded draft's space shows in the first render. A query client of its own: the root layout has
 * already dehydrated the request's. `null` when the read fails: the browser then fetches the list as
 * it would without this, and the procedure has logged the failure.
 */
export async function prefetchSpaces(): Promise<DehydratedState | null> {
  const { caller, trpc } = getServerTRPC()

  let spaces
  try {
    spaces = await caller.space.list()
  } catch {
    return null
  }

  const queryClient = makeQueryClient()
  queryClient.setQueryData(trpc.space.list.queryOptions().queryKey, spaces)
  return dehydrate(queryClient)
}
