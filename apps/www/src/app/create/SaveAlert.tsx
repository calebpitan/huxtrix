'use client'

import { Button } from '@/components/ui/button'
import { useSaveStatus, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import {
  OPEN_POST_LABEL,
  SIGN_IN_LABEL,
  TRY_AGAIN_LABEL,
  saveAlertCopy,
} from '@/compositions/editor/draft-save-copy'
import { Links } from '@/lib/links'
import { cn } from '@/lib/utils'

import { createPaths } from './paths'

/**
 * What the author must know about saving that the header's word does not say: why saving
 * stopped, at every width, and, below `lg` where the header is hidden, a failed or offline save.
 * Its words are `draft-save-copy.ts`'s; its state is the queue's `trouble` (`useSaveStatus`), so it
 * stays the same node from the first failure until a save is confirmed, retries included. It is
 * not a live region: `SaveAnnouncer` speaks for it, once.
 */
export function SaveAlert() {
  const { session, draftId } = useTextEditor()
  const status = useSaveStatus()
  if (!status) return null

  // The narrow copy, hidden from `lg` up by CSS unless saving stopped: a failed or offline save has
  // the header's word there. No width is read in script, so the server renders the same.
  if (!status.trouble) return null
  // A conflict is the conflict dialog's (`DraftConflict`): one place says it, not two.
  if (status.trouble === 'stopped' && status.reason === 'conflict') return null
  const copy = saveAlertCopy(status.trouble, status.reason, { narrow: true })
  if (!copy) return null
  const narrowOnly = saveAlertCopy(status.trouble, status.reason, { narrow: false }) === null

  const handleTryAgain = () => {
    session.saveQueue?.retry()
  }

  return (
    <div
      data-component="save-alert"
      className={cn(
        'text-foreground mx-2 my-2 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm',
        narrowOnly && 'lg:hidden',
      )}
    >
      <p className="min-w-0 flex-1">{copy.message}</p>
      {status.reason === 'draft-published' && draftId !== null && (
        // A full load: the server answers the draft's address with a redirect to the post.
        <a className="font-bold underline" href={createPaths(draftId).edit}>
          {OPEN_POST_LABEL}
        </a>
      )}
      {copy.action === 'sign-in' && (
        <a
          className="font-bold underline"
          href={Links.signin(createPaths(draftId).edit)}
          target="_blank"
          rel="noreferrer"
        >
          {SIGN_IN_LABEL}
        </a>
      )}
      {copy.action !== null && (
        <Button type="button" size="sm" variant="secondary" onClick={handleTryAgain}>
          {TRY_AGAIN_LABEL}
        </Button>
      )}
    </div>
  )
}
