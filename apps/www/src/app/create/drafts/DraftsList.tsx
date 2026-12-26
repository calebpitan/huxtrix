'use client'

import { useRef, useState } from 'react'

import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DeleteDraftDialog } from '@/compositions/drafts/DeleteDraftDialog'
import { DraftRow } from '@/compositions/drafts/DraftRow'
import { draftName } from '@/compositions/drafts/draft-label'
import { type DraftListItem, useDraftList } from '@/compositions/drafts/draft-list'
import { useDeleteDraft } from '@/compositions/drafts/use-delete-draft'

import { useDraftsBack } from './use-drafts-back'

/**
 * `/create/drafts`: every draft of the author, newest first, articles and short posts, in the
 * rows the side panel uses, full width, each with a delete button that asks first. Up to
 * `DRAFT_LIST_LIMIT` (200) rows, drawn without paging.
 */
export function DraftsList() {
  const { state, drafts, retry } = useDraftList()
  const { deleting, errors, deleteDraft } = useDeleteDraft()
  const [confirming, setConfirming] = useState<DraftListItem | null>(null)
  // Said once, politely, when a draft has gone: the row leaving is not announced by itself.
  const [announcement, setAnnouncement] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const handleBack = useDraftsBack()
  // The row's delete button that opened the dialog, to give focus back to when it closes.
  const openerRef = useRef<HTMLElement | null>(null)
  // Whether the dialog has finished closing. Until then the page outside it is inert (the phone's
  // sheet keeps it so through its closing travel) and nothing there can take focus.
  const closedRef = useRef(true)
  // A delete went through while the dialog was still closing: focus the heading once it has.
  const headingDueRef = useRef(false)

  const focusHeading = () => {
    headingDueRef.current = false
    headingRef.current?.focus()
  }
  const handleAskToDelete = (draft: DraftListItem) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    closedRef.current = false
    headingDueRef.current = false
    setConfirming(draft)
  }
  const handleCloseAutoFocus = (event: Event) => {
    closedRef.current = true
    event.preventDefault()
    const opener = openerRef.current
    // The opener is gone, or disabled while its delete is on the way: the heading stands in.
    if (headingDueRef.current || !opener?.isConnected || opener.matches(':disabled')) {
      focusHeading()
      return
    }
    opener.focus()
  }
  const handleCancelDelete = () => setConfirming(null)
  const handleConfirmDelete = (draft: DraftListItem) => {
    setConfirming(null)
    setAnnouncement('')
    void deleteDraft(draft).then((gone) => {
      // The row and its button go: focus moves to the page's heading rather than to nothing.
      if (!gone) return
      setAnnouncement(`Deleted ${draftName(draft)}.`)
      if (closedRef.current) focusHeading()
      else headingDueRef.current = true
    })
  }

  return (
    <section
      aria-labelledby="drafts-heading"
      className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 px-4 py-6 lg:px-0"
    >
      <div className="flex items-center gap-3">
        {/* Below lg the app bar has Back and New draft; from lg it is hidden, and these show. */}
        <Button
          type="button"
          variant="link"
          className="hidden px-0 text-base lg:inline-flex"
          onClick={handleBack}
        >
          Back
        </Button>
        <h1
          ref={headingRef}
          id="drafts-heading"
          tabIndex={-1}
          className="flex-1 text-2xl font-semibold outline-none"
        >
          Drafts
        </h1>
        <Button asChild className="hidden rounded-full px-5 lg:inline-flex" size="sm">
          <Link href="/create">New draft</Link>
        </Button>
      </div>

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

      <p role="status" className="sr-only">
        {announcement}
      </p>

      <DeleteDraftDialog
        draft={confirming}
        onCancel={handleCancelDelete}
        onConfirm={handleConfirmDelete}
        onCloseAutoFocus={handleCloseAutoFocus}
      />
    </section>
  )
}
