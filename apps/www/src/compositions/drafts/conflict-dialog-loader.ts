import type { ComponentType } from 'react'

import type { DraftConflictDialogProps } from './DraftConflictDialog'

/**
 * The conflict dialog's code: a chunk of its own, fetched the first time a conflict needs it. (The
 * diff library it uses, `@platejs/diff`, is in the editor's code already, through
 * `@platejs/suggestion`.) It rejects when the chunk cannot be fetched; calling it again tries again.
 */
export function loadConflictDialog(): Promise<ComponentType<DraftConflictDialogProps>> {
  return import('./DraftConflictDialog').then((module) => module.DraftConflictDialog)
}

const DIALOG_WANTED = 'hux:conflict-dialog-wanted'

/**
 * Something on the page needs the conflict answered (Publish was pressed with saving stopped at a
 * conflict): `DraftConflict` loads the dialog's code again if it could not, as its Try again does.
 */
export function wantConflictDialog() {
  window.dispatchEvent(new Event(DIALOG_WANTED))
}

/** Calls `listener` on each `wantConflictDialog`; returns the unsubscribe. */
export function onConflictDialogWanted(listener: () => void): () => void {
  window.addEventListener(DIALOG_WANTED, listener)
  return () => {
    window.removeEventListener(DIALOG_WANTED, listener)
  }
}
