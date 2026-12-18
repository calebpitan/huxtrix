'use client'

import { useSaveStatus, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { SAVE_STATUS_WORDS } from '@/compositions/editor/draft-save-copy'
import { draftStatusLabel, draftWordCount } from '@/compositions/editor/draft-text'

/** The editor header's status line: the save status from the queue, then the counts. */
export function DraftStatus() {
  const editor = useTextEditor()
  const status = useSaveStatus()

  if (editor.draft.type !== 'article') return null

  const words = draftWordCount(editor.draft)
  const word = status ? SAVE_STATUS_WORDS[status.phase] : null
  const saved = status?.phase === 'saved'

  return (
    <p className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm" aria-live="polite">
      {saved && <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
      <span className="truncate">{draftStatusLabel(word, words)}</span>
    </p>
  )
}
