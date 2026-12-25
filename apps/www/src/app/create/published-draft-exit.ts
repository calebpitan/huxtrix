'use client'

import { useLayoutEffect, useSyncExternalStore } from 'react'

import { useRouter } from 'next/navigation'

import { publishedPostHref, subscribePublishedDrafts } from '@/compositions/drafts/published-drafts'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

const serverHref = () => null

/**
 * Where the post of the scope's draft is, when this tab published it. If so, the page goes there
 * and the caller renders nothing.
 *
 * - On render: a Back to a published draft's editor or publish step, served from Next's client
 *   cache with its old copy, never shows it again (see `published-drafts.ts`).
 * - While mounted: the publish marks the draft once the server answered, and the page showing it
 *   leaves for the post. Until it has, the editor stays read-only (the draft is still locked).
 */
export function usePublishedDraftExit(): boolean {
  const router = useRouter()
  const { draftId, scopeKey } = useTextEditor()
  const id = draftId ?? scopeKey
  const href = useSyncExternalStore(
    subscribePublishedDrafts,
    () => publishedPostHref(id),
    serverHref,
  )

  useLayoutEffect(() => {
    if (href) router.replace(href)
  }, [href, router])

  return href !== null
}
