'use client'

import type { DraftListItemReadEntity } from '@hux/trpc'
import { useTRPC } from '@hux/trpc/react'
import { type QueryClient, useQuery } from '@tanstack/react-query'

/** One row of `draft.list`: `{ id, type, title, updatedAt }`, no body. */
export type DraftListItem = DraftListItemReadEntity

export type DraftListState = 'loading' | 'ready' | 'error'

export interface DraftListResult {
  /** `ready` only once the server has answered; a failed read is `error`, never an empty list */
  state: DraftListState
  /** The author's drafts, most recently edited first; empty until `ready` */
  drafts: DraftListItem[]
  /** Asks the server again, after a failure */
  retry: () => void
}

type TRPC = ReturnType<typeof useTRPC>

/**
 * The one query both lists read: the side panel and `/create/drafts`. The create layout fills it
 * on the server (`drafts-prefetch.ts`), so neither flashes "No drafts yet" before the real list.
 * A tab that comes back into focus asks again whatever the list's age, so a draft another tab made
 * or deleted shows here then.
 */
export function draftListQueryOptions(trpc: TRPC) {
  return trpc.draft.list.queryOptions(undefined, { refetchOnWindowFocus: 'always' })
}

/** The author's drafts, from the shared query. */
export function useDraftList(): DraftListResult {
  const trpc = useTRPC()
  const query = useQuery(draftListQueryOptions(trpc))

  const state: DraftListState = query.data
    ? 'ready'
    : query.isError && !query.isFetching
      ? 'error'
      : 'loading'

  const { refetch } = query
  const retry = () => void refetch()

  return { state, drafts: query.data ?? [], retry }
}

/** Marks the list stale and reads it again where it is shown: after a first save, a publish. */
export function invalidateDraftList(queryClient: QueryClient, trpc: TRPC) {
  return queryClient.invalidateQueries({ queryKey: draftListQueryOptions(trpc).queryKey })
}

/** Takes a deleted draft out of the cached list at once; the server has said it is gone. */
export function removeFromDraftList(queryClient: QueryClient, trpc: TRPC, id: string) {
  queryClient.setQueryData(draftListQueryOptions(trpc).queryKey, (list) =>
    list?.filter((row) => row.id !== id),
  )
}

/** What a confirmed save tells the list (see `DraftListJoins.subscribeSaved`). */
export interface DraftSavedEvent {
  id: string
  revision: number
  /** The save created the row: the draft's first save */
  created: boolean
  title: string
  type: DraftListItem['type']
  /** The row's `updated_at`, as `draft.save` answers it */
  savedAt: Date
}

/**
 * Brings the cached list up to a confirmed save. A created draft, or one the cached list does not
 * hold, makes the list read again: a patch never invents a row. A list not in the cache is left
 * alone: whoever reads it next asks the server. Otherwise the row moves to the top with the
 * saved title, type and time, and the list is marked stale without reading it now, so the next
 * mount or focus asks the server, and typing does not cost a read every few seconds.
 */
export function applySavedDraft(queryClient: QueryClient, trpc: TRPC, event: DraftSavedEvent) {
  const { queryKey } = draftListQueryOptions(trpc)
  const list = queryClient.getQueryData(queryKey)
  if (!list) return

  const row = list.find((item) => item.id === event.id)
  if (event.created || !row) {
    void queryClient.invalidateQueries({ queryKey })
    return
  }

  const saved: DraftListItem = {
    ...row,
    title: event.title,
    type: event.type,
    updatedAt: event.savedAt,
  }
  queryClient.setQueryData(queryKey, [saved, ...list.filter((item) => item.id !== event.id)])
  void queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
}
