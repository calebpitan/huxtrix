'use client'

import { useRouter } from 'next/navigation'

import { draftsReturnPath } from '../drafts-return'

/**
 * Back from the drafts page, the one rule for both Back controls (the narrow app bar's, and the
 * page's own from `lg`): where the author came from inside the create pages, never to a new draft
 * behind their back. `router.back()` when a link to this page remembered an address (see
 * `drafts-return.ts`); `/create` only when there is none, because the page was loaded or typed in.
 */
export function useDraftsBack(): () => void {
  const router = useRouter()
  return () => {
    if (draftsReturnPath() === null) router.push('/create')
    else router.back()
  }
}
