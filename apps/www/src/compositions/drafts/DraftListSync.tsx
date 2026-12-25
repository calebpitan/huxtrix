'use client'

import { useEffect } from 'react'

import { useTRPC } from '@hux/trpc/react'
import { useQueryClient } from '@tanstack/react-query'

import { useDraftListJoins } from './draft-joins'
import { applySavedDraft } from './draft-list'

/**
 * Keeps the cached draft list up to every confirmed save of the create layout's drafts, while the
 * layout is mounted: a first save makes the list read again, a later one moves its row to the top
 * (see `applySavedDraft`). Renders nothing.
 */
export function DraftListSync() {
  const joins = useDraftListJoins()
  const queryClient = useQueryClient()
  const trpc = useTRPC()

  useEffect(
    () => joins.subscribeSaved((event) => applySavedDraft(queryClient, trpc, event)),
    [joins, queryClient, trpc],
  )

  return null
}
