'use client'

import { useEffect, useLayoutEffect, useState } from 'react'

import { useRouter } from 'next/navigation'

import { isDraftDeleted } from '@/compositions/drafts/deleted-drafts'
import { useDraftStore, useTextEditor } from '@/compositions/editor/TextEditorProvider'

/**
 * Whether the scope's draft was deleted in this tab. If so, the page goes to `/create/drafts` and
 * the caller renders nothing.
 *
 * - On render: a Back to a deleted draft's editor or publish step, served from Next's client cache
 *   with its old copy, never shows it again (see `deleted-drafts.ts`).
 * - While mounted: when the store drops the draft (`store.onDrop`) after this tab deleted it, the
 *   page showing it leaves. A drop for another reason (a publish, #78) is not a delete, and the
 *   page stays for its own flow.
 */
export function useDeletedDraftExit(): boolean {
  const router = useRouter()
  const store = useDraftStore()
  const { scopeKey } = useTextEditor()
  const [dropped, setDropped] = useState<string | null>(null)
  const deleted = isDraftDeleted(scopeKey) || (dropped !== null && dropped === scopeKey)

  useEffect(
    () =>
      store.onDrop((id) => {
        if (id === scopeKey && isDraftDeleted(id)) setDropped(id)
      }),
    [store, scopeKey],
  )

  useLayoutEffect(() => {
    if (deleted) router.replace('/create/drafts')
  }, [deleted, router])

  return deleted
}
