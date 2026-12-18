'use client'

import { useRef, useState } from 'react'

import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DeleteDraftDialog } from '@/compositions/drafts/DeleteDraftDialog'
import { DraftRow } from '@/compositions/drafts/DraftRow'
import { type DraftListItem, useDraftList } from '@/compositions/drafts/draft-list'
import { useDeleteDraft } from '@/compositions/drafts/use-delete-draft'

/**
 * `/create/drafts`: every draft of the author, newest first, articles and short posts, in the
 * rows the side panel uses, full width, each with a delete button that asks first. Up to
 * `DRAFT_LIST_LIMIT` (200) rows, drawn without paging.
 */
export function DraftsList() {
  const { state, drafts, retry } = useDraftList()
  const { deleting, errors, deleteDraft } = useDeleteDraft()
  const [confirming, setConfirming] = useState<DraftListItem | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // The row's delete button that opened the dialog, to give focus back to when it closes.
  const openerRef = useRef<HTMLElement | null>(null)

  const handleAskToDelete = (draft: DraftListItem) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setConfirming(draft)
  }
  const handleCloseAutoFocus = (event: Event) => {
    const opener = openerRef.current
    if (!opener?.isConnected) return
    event.preventDefault()
    opener.focus()
  }
  const handleCancelDelete = () => setConfirming(null)
  const handleConfirmDelete = (draft: DraftListItem) => {
    setConfirming(null)
    void deleteDraft(draft).then((gone) => {
      // The row and its button go: focus moves to the page's heading rather than to nothing.
      if (gone) headingRef.current?.focus()
    })
  }

  return (
    <section
      aria-labelledby="drafts-heading"
      className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 px-4 py-6 lg:px-0"
    >
      <h1
        ref={headingRef}
        id="drafts-heading"
        tabIndex={-1}
        className="text-2xl font-semibold outline-none"
      >
        Drafts
      </h1>

      {state === 'loading' ? (
        <div aria-busy="true" aria-label="Loading your drafts" className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      ) : state === 'error' ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground">Couldn’t load your drafts.</p>
          <Button type="button" variant="link" className="h-auto p-0" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : drafts.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground">No drafts yet</p>
          <Button asChild className="rounded-full px-5" size="sm">
            <Link href="/create">Start a draft</Link>
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-1">
          {drafts.map((draft) => (
            <DraftRow
              key={draft.id}
              draft={draft}
              onDelete={handleAskToDelete}
              deleting={deleting.has(draft.id)}
              error={errors.get(draft.id)}
            />
          ))}
        </ul>
      )}

      <DeleteDraftDialog
        draft={confirming}
        onCancel={handleCancelDelete}
        onConfirm={handleConfirmDelete}
        onCloseAutoFocus={handleCloseAutoFocus}
      />
    </section>
  )
}
