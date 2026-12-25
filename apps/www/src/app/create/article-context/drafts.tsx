'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DraftRow } from '@/compositions/drafts/DraftRow'
import { useDraftListJoins } from '@/compositions/drafts/draft-joins'
import { useDraftList } from '@/compositions/drafts/draft-list'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { rememberDraftsReturn } from '../drafts-return'

/** How many drafts the side panel lists: what the mock-up shows. */
export const PANEL_DRAFTS = 3

/**
 * The side panel's Drafts: the three most recently edited drafts other than the open one, and
 * "View all" for the rest at `/create/drafts`. "View all" is left out once the list is known to be
 * empty: the page would only say "No drafts yet" again. It stays while the list loads or failed,
 * and when the open draft is the only one, which the page lists and can delete.
 */
export function ArticleDrafts() {
  const pathname = usePathname()
  const { scopeKey, draftId } = useTextEditor()
  const joins = useDraftListJoins()
  const { state, drafts, retry } = useDraftList()
  // The session's id, not the scope's key: a draft made on this page keeps the key `null` after its
  // first save gives it an id.
  const others = drafts.filter((draft) => draft.id !== draftId)
  const none = state === 'ready' && drafts.length === 0

  const handleViewAll = () => rememberDraftsReturn(pathname)
  // Switching drafts loses nothing (the layout keeps every session), and starts the open one's save.
  const handleOpen = () => joins.saveNow(scopeKey)

  return (
    <section aria-labelledby="article-drafts-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="article-drafts-heading" className="text-sm font-semibold">
          Drafts
        </h2>
        {none ? null : (
          <Link
            href="/create/drafts"
            onClick={handleViewAll}
            className="text-muted-foreground hover:text-foreground text-sm"
          >
            View all
          </Link>
        )}
      </div>

      {state === 'loading' ? (
        <div aria-busy="true" aria-label="Loading your drafts" className="mt-3 flex flex-col gap-3">
          {Array.from({ length: PANEL_DRAFTS }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      ) : state === 'error' ? (
        <div className="mt-4 flex flex-col items-start gap-2">
          <p className="text-muted-foreground text-sm">Couldn’t load your drafts.</p>
          <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : others.length === 0 ? (
        <p className="text-muted-foreground mt-4 text-sm">
          {drafts.length === 0 ? 'No drafts yet' : 'No other drafts'}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-1">
          {others.slice(0, PANEL_DRAFTS).map((draft) => (
            <DraftRow key={draft.id} draft={draft} onOpen={handleOpen} />
          ))}
        </ul>
      )}
    </section>
  )
}
