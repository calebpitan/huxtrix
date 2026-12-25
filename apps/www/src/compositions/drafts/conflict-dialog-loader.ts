import type { ComponentType } from 'react'

import type { DraftConflictDialogProps } from './DraftConflictDialog'

/**
 * The conflict dialog's code, with `@platejs/diff`: a chunk of its own, fetched the first time a
 * conflict needs it. It rejects when the chunk cannot be fetched; calling it again tries again.
 */
export function loadConflictDialog(): Promise<ComponentType<DraftConflictDialogProps>> {
  return import('./DraftConflictDialog').then((module) => module.DraftConflictDialog)
}
