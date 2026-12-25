'use client'

import { useMemo } from 'react'

import { useOnDevice, useSaveStatus, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import {
  ON_DEVICE_WORD,
  SAVE_STATUS_WORDS,
  showsOnDevice,
} from '@/compositions/editor/draft-save-copy'
import { draftStatusLabel, draftWordCount } from '@/compositions/editor/draft-text'

/** Phases a short post's header shows a status for: its text is not saved and nothing is trying. */
const POST_STATUS_PHASES = new Set(['failed', 'offline', 'stopped'])

/**
 * The editor header's status line. An article: the save status from the queue, then the counts,
 * counted again only when the title, the subtitle or the body changes. A short post: a status only
 * when its save has failed, is offline or has stopped. Not a live region (`SaveAnnouncer` is).
 */
export function DraftStatus() {
  const { draft } = useTextEditor()
  const status = useSaveStatus()
  const onDevice = useOnDevice()
  const { title, subtitle, body } = draft
  const words = useMemo(() => draftWordCount({ title, subtitle, body }), [title, subtitle, body])

  const word = !status
    ? null
    : showsOnDevice(status, onDevice)
      ? ON_DEVICE_WORD
      : SAVE_STATUS_WORDS[status.phase]

  if (draft.type !== 'article') {
    if (!status || !POST_STATUS_PHASES.has(status.phase) || !word) return null
    return <p className="text-muted-foreground min-w-0 truncate text-sm">{word}</p>
  }

  const saved = status?.phase === 'saved'
  return (
    <p className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm">
      {saved && <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
      <span className="truncate">{draftStatusLabel(word, words)}</span>
    </p>
  )
}
