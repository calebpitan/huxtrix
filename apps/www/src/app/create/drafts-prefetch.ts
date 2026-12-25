import 'server-only'

import { makeQueryClient } from '@hux/trpc/react'
import { type DehydratedState, dehydrate } from '@tanstack/react-query'

import { getServerTRPC } from '@/lib/trpc/server'

/**
 * `draft.list`, read in process and dehydrated under the key the browser's `useDraftList` reads,
 * so the side panel and `/create/drafts` show the author's drafts in their first render. A query
 * client of its own, as `prefetchSpaces` has. `null` when the read fails: the page still renders,
 * the browser asks for the list itself, and the procedure has logged the failure.
 */
export async function prefetchDrafts(): Promise<DehydratedState | null> {
  const { caller, trpc } = getServerTRPC()

  let drafts
  try {
    drafts = await caller.draft.list()
  } catch {
    return null
  }

  const queryClient = makeQueryClient()
  queryClient.setQueryData(trpc.draft.list.queryOptions().queryKey, drafts)
  return dehydrate(queryClient)
}
