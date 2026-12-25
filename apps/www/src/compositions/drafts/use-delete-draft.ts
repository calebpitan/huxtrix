'use client'

import { useState } from 'react'

import { useTRPC } from '@hux/trpc/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'

import { useRouter } from 'next/navigation'

import { markDraftDeleted } from './deleted-drafts'
import { useDraftListJoins } from './draft-joins'
import { draftName } from './draft-label'
import { type DraftListItem, invalidateDraftList, removeFromDraftList } from './draft-list'

/** Where one draft's delete stands, by id. A draft with neither is idle. */
export interface DraftDeletes {
  /** The drafts whose delete is waiting on the server */
  deleting: ReadonlySet<string>
  /** Why the last delete of a draft failed, by id */
  errors: ReadonlyMap<string, string>
  /** Deletes the draft; resolves with whether it is gone */
  deleteDraft: (draft: DraftListItem) => Promise<boolean>
}

/** `draft-not-found` from `draft.delete` means done: the draft is not the caller's now. */
function isGone(error: unknown): boolean {
  if (!(error instanceof TRPCClientError)) return false
  const data: unknown = error.data
  return (
    typeof data === 'object' &&
    data !== null &&
    'reason' in data &&
    data.reason === 'draft-not-found'
  )
}

/**
 * Deletes drafts from the list, honestly: a row leaves only once the server has said done.
 *
 * 1. This tab's saves of the draft stop, and the delete waits until none is in flight
 *    (`pauseSaving`), so no save already on the wire can follow the delete and create it again.
 * 2. `draft.delete`.
 * 3. Done, or `draft-not-found`: the draft's sessions are dropped (nothing saves it again), the row
 *    leaves both lists, the list is read again, the tab remembers the id (a Back to its editor
 *    leaves at once), and the route is refreshed.
 * 4. Anything else: the draft saves again as before, the row stays, and says why.
 */
export function useDeleteDraft(): DraftDeletes {
  const trpc = useTRPC()
  // One mutation for every row: each call's promise answers that call alone.
  const { mutateAsync: sendDelete } = useMutation(trpc.draft.delete.mutationOptions())
  const queryClient = useQueryClient()
  const router = useRouter()
  const joins = useDraftListJoins()
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(() => new Set())
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(() => new Map())

  const settle = (id: string, error: string | null) => {
    setDeleting((current) => {
      const next = new Set(current)
      next.delete(id)
      return next
    })
    setErrors((current) => {
      const next = new Map(current)
      if (error) next.set(id, error)
      else next.delete(id)
      return next
    })
  }

  const deleteDraft = async (draft: DraftListItem) => {
    const { id } = draft
    setDeleting((current) => new Set(current).add(id))
    setErrors((current) => {
      const next = new Map(current)
      next.delete(id)
      return next
    })

    const paused = await joins.pauseSaving(id)
    let gone: boolean
    try {
      await sendDelete({ id })
      gone = true
    } catch (error) {
      gone = isGone(error)
    }

    if (!gone) {
      paused.resume()
      settle(id, `Couldn’t delete ${draftName(draft)}. Try again.`)
      return false
    }

    // Marked first: the drop tells the store's listeners, and a page showing the draft leaves for
    // the drafts page only for a draft this tab deleted (see `deleted-draft-exit.ts`).
    markDraftDeleted(id)
    paused.drop()
    removeFromDraftList(queryClient, trpc, id)
    settle(id, null)
    void invalidateDraftList(queryClient, trpc)
    router.refresh()
    return true
  }

  return { deleting, errors, deleteDraft }
}
