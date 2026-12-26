'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { useDraftListJoins } from '@/compositions/drafts/draft-joins'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { cn } from '@/lib/utils'

import { rememberDraftsReturn } from './drafts-return'

export interface DraftsLinkProps {
  className?: string
}

/**
 * "Drafts", to `/create/drafts`, on the editor step wherever the side panel's Drafts section is
 * not on screen: in Article mode the panel shows from `xl`, so the link hides from `xl`; in Post
 * mode the panel has no Drafts, so the link always shows. By class only, so the server's markup
 * is the browser's at every width.
 *
 * It does what "View all" does: remembers where it was followed from, for the drafts page's Back,
 * and starts the open draft's save.
 */
export function DraftsLink({ className }: DraftsLinkProps) {
  const pathname = usePathname()
  const { scopeKey, draft } = useTextEditor()
  const joins = useDraftListJoins()

  const handleFollow = () => {
    rememberDraftsReturn(pathname)
    joins.saveNow(scopeKey)
  }

  return (
    <Button
      asChild
      variant="link"
      className={cn('text-base', draft.type === 'article' && 'xl:hidden', className)}
    >
      <Link href="/create/drafts" onClick={handleFollow}>
        Drafts
      </Link>
    </Button>
  )
}
