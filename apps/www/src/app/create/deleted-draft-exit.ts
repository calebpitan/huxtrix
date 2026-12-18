'use client'

import { useLayoutEffect } from 'react'

import { useRouter } from 'next/navigation'

import { isDraftDeleted } from '@/compositions/drafts/deleted-drafts'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

/**
 * Whether the scope's draft was deleted in this tab. If so, the page goes to `/create/drafts` and
 * the caller renders nothing: a Back to a deleted draft's editor or publish step, served from
 * Next's client cache with its old copy, never shows it again (see `deleted-drafts.ts`).
 */
export function useDeletedDraftExit(): boolean {
  const router = useRouter()
  const { scopeKey } = useTextEditor()
  const deleted = isDraftDeleted(scopeKey)

  useLayoutEffect(() => {
    if (deleted) router.replace('/create/drafts')
  }, [deleted, router])

  return deleted
}
