'use client'

import { Button } from '@/components/ui/button'
import { useOnDevice, useSaveStatus, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import {
  OPEN_POST_LABEL,
  SIGN_IN_LABEL,
  TRY_AGAIN_LABEL,
  saveAlertCopy,
} from '@/compositions/editor/draft-save-copy'
import { Links } from '@/lib/links'

import { createPaths } from './paths'

/**
 * What the author must know about saving while a save is failing, offline or stopped: said in
 * full, with Try again where there is one, at every width. The header's line has no room for it
 * between `lg` and the widest layouts (its phrase is dropped rather than cut), and is hidden below
 * `lg`. Its words are `draft-save-copy.ts`'s; its state is the queue's `trouble`
 * (`useSaveStatus`), so it stays the same node from the first failure until a save is confirmed,
 * retries included. It is not a live region: `SaveAnnouncer` speaks for it, once.
 */
export function SaveAlert() {
  const { session, draftId } = useTextEditor()
  const status = useSaveStatus()
  const onDevice = useOnDevice()
  if (!status?.trouble) return null
  // A conflict is the conflict dialog's (`DraftConflict`): one place says it, not two.
  if (status.trouble === 'stopped' && status.reason === 'conflict') return null
  const copy = saveAlertCopy(status.trouble, status.reason, { onDevice })
  if (!copy) return null

  const handleTryAgain = () => {
    session.saveQueue?.retry()
  }

  return (
    <div
      data-component="save-alert"
      className="text-foreground mx-2 my-2 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm"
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
