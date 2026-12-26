'use client'

import { useMemo } from 'react'

import { useOnDevice, useSaveStatus, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import {
  ON_DEVICE_WORD,
  SAVE_STATUS_WORDS,
  showsOnDevice,
} from '@/compositions/editor/draft-save-copy'
import { draftCountsLabel, draftWordCount } from '@/compositions/editor/draft-text'

/** Phases a short post's header shows a status for: its text is not saved and nothing is trying. */
const POST_STATUS_PHASES = new Set(['failed', 'offline', 'stopped'])

/**
 * The editor header's status line. An article: the save status from the queue, then the counts,
 * counted again only when the title, the subtitle or the body changes. A short post: a status only
 * when its save has failed, is offline or has stopped. Not a live region (`SaveAnnouncer` is).
 *
 * An article's line is one row whose items wrap out of sight (`flex-wrap` at one line's height,
 * the rest clipped). The state phrase and the counts are separate items, so the counts give way
 * first, and a phrase that does not fit whole goes too rather than being cut. The empty first item
 * holds the row once the phrase has gone. A failing, offline or stopped save is said in full, at
 * every width, by `SaveAlert`.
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
    <p
      data-component="draft-status"
      className="text-muted-foreground flex h-5 min-w-0 flex-wrap items-center overflow-hidden text-sm leading-5"
    >
      <span className="h-5 w-0" aria-hidden />
      {word && (
        <span data-part="state" className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          {saved && <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
          {word}
        </span>
      )}
      <span data-part="counts" className="whitespace-nowrap">
        {word && (
          <span className="px-1" aria-hidden>
            ·
          </span>
        )}
        {draftCountsLabel(words)}
      </span>
    </p>
  )
}
