'use client'

import { type ComponentType, useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useSaveStatus, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { type SavedCopy, readSavedCopy } from '@/compositions/editor/conflict-copy'
import { STOP_REASON_COPY, TRY_AGAIN_LABEL } from '@/compositions/editor/draft-save-copy'

import type { ConflictDone, DraftConflictDialogProps } from './DraftConflictDialog'
import { loadConflictDialog, onConflictDialogWanted } from './conflict-dialog-loader'

type DialogModule = ComponentType<DraftConflictDialogProps>

export interface DraftConflictProps {
  /**
   * Moves focus into the page once the dialog closes: into the editor on the editor page, to the
   * heading on the publish step. Called at that moment, after a replaced draft has remounted.
   */
  focusPage: (after: ConflictClosedBy) => void
}

/** How the dialog's choice left this draft: its own text `kept`, or `replaced` by the saved copy */
export type ConflictClosedBy = 'kept' | 'replaced'

/**
 * Shows the conflict dialog while saving is stopped by a newer saved copy, beside the save alert
 * (which says nothing about a conflict). The dialog holds through a choice, and a polite line says
 * what the choice did. When the dialog's code cannot load, the warning of before #72 shows in its
 * place, with a way to load it again.
 */
export function DraftConflict({ focusPage }: DraftConflictProps) {
  const { session } = useTextEditor()
  const status = useSaveStatus()
  const raw =
    status?.phase === 'stopped' && status.reason === 'conflict' ? status.conflict : undefined

  const [seen, setSeen] = useState<unknown>(undefined)
  const [active, setActive] = useState<SavedCopy | null>(null)
  // The copy the dialog last showed, kept while it closes
  const [shown, setShown] = useState<SavedCopy | null>(null)
  const [changedAgain, setChangedAgain] = useState(false)
  const [unreadable, setUnreadable] = useState(false)
  const [done, setDone] = useState('')
  // The revision the draft was at when the line was set: a later save, or an edit, clears it.
  const [doneAt, setDoneAt] = useState(0)
  // What the line says once the save a choice started is confirmed (Keep this version, Keep both)
  const [afterSave, setAfterSave] = useState<string | null>(null)
  if (afterSave !== null) {
    if (status?.phase === 'saved' && !status.unsaved) {
      setAfterSave(null)
      setDone(afterSave)
      setDoneAt(status.revision)
    }
  } else if (done && status && (status.unsaved || status.revision > doneAt)) {
    setDone('')
  }
  // A new conflict copy, read once: it opens the dialog, or replaces the one it shows.
  if (raw !== seen) {
    setSeen(raw)
    if (raw !== undefined) {
      const copy = readSavedCopy(raw)
      setUnreadable(copy === null)
      if (copy) {
        // Met while the dialog was open, or by the save a choice started
        setChangedAgain(active !== null || afterSave !== null)
        setActive(copy)
        setShown(copy)
        // The line a choice is waiting to say is not said: this conflict is answered first. With it
        // cleared, the rule above clears a line already said, as the conflict's save is unsaved.
        setAfterSave(null)
      }
    }
  }

  const [Dialog, setDialog] = useState<DialogModule | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const load = useCallback(
    () =>
      loadConflictDialog().then(
        (component) => {
          setLoadFailed(false)
          setDialog(() => component)
        },
        () => setLoadFailed(true),
      ),
    [],
  )
  const wanted = active !== null && Dialog === null
  useEffect(() => {
    if (wanted) void load()
  }, [load, wanted])
  // A press elsewhere that needs the conflict answered tries the dialog's code again.
  useEffect(
    () =>
      onConflictDialogWanted(() => {
        if (wanted) void load()
      }),
    [load, wanted],
  )

  const [closedBy, setClosedBy] = useState<ConflictClosedBy>('kept')
  const handleDone = (outcome: ConflictDone) => {
    setClosedBy(outcome.replaced ? 'replaced' : 'kept')
    setActive(null)
    setChangedAgain(false)
    setDone(outcome.now)
    setAfterSave(outcome.afterSave ?? null)
    // Read from the session, not this render's status: the choice's save may have landed since.
    const snapshot = session.getSnapshot()
    setDoneAt(snapshot.save?.revision ?? snapshot.revision)
  }
  const handleCloseAutoFocus = (event: Event) => {
    event.preventDefault()
    focusPage(closedBy)
  }
  const handleTryAgain = () => {
    void load()
  }

  const fallback = (unreadable && raw !== undefined) || (active !== null && loadFailed)

  return (
    <>
      <p
        role="status"
        data-component="conflict-status"
        className={done ? 'text-muted-foreground mx-2 my-2 text-sm' : 'sr-only'}
      >
        {done}
      </p>
      {fallback ? (
        <div
          data-component="conflict-fallback"
          className="text-foreground mx-2 my-2 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <p className="min-w-0 flex-1">{STOP_REASON_COPY.conflict.message}</p>
          {loadFailed && !unreadable ? (
            <Button size="sm" variant="secondary" onClick={handleTryAgain}>
              {TRY_AGAIN_LABEL}
            </Button>
          ) : null}
        </div>
      ) : null}
      {shown && Dialog ? (
        <Dialog
          open={active !== null}
          copy={shown}
          changedAgain={changedAgain}
          onDone={handleDone}
          onCloseAutoFocus={handleCloseAutoFocus}
        />
      ) : null}
    </>
  )
}
