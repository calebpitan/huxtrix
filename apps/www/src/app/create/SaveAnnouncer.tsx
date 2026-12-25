'use client'

import { useState } from 'react'

import { useSaveStatus } from '@/compositions/editor/TextEditorProvider'
import { SAVED_AGAIN_ANNOUNCEMENT, saveAlertCopy } from '@/compositions/editor/draft-save-copy'
import type { DraftSaveStatus } from '@/compositions/editor/draft-save-queue'

/**
 * The one thing a screen reader is told about saving: once when saving runs into trouble (a failed
 * request, offline, or a stop, worded as the notice words it), once more when a stop follows a
 * failure, and once when a save is confirmed again. Nothing while the author types, and nothing for
 * a retry. The visible status lines are not live regions.
 */
export function SaveAnnouncer() {
  const status = useSaveStatus()
  const key = troubleKey(status)
  const [seen, setSeen] = useState<{ key: string | null; text: string }>({ key: null, text: '' })

  if (key !== seen.key) {
    // Derived from the status during render: React re-renders at once with the new text.
    setSeen({ key, text: announcementFor(status, seen.key) })
  }

  return (
    <div role="status" className="sr-only" data-component="save-announcer">
      {seen.text}
    </div>
  )
}

/** One key per thing worth saying: a failure (failed or offline alike), a stop, or none. */
function troubleKey(status: DraftSaveStatus | null): string | null {
  if (!status?.trouble) return null
  if (status.trouble === 'stopped') return `stopped:${status.reason ?? ''}`
  return 'failing'
}

function announcementFor(status: DraftSaveStatus | null, previous: string | null): string {
  if (status?.trouble) {
    return saveAlertCopy(status.trouble, status.reason, { narrow: true })?.message ?? ''
  }
  // Out of trouble: a confirmed save after a failure. Leaving the draft says nothing.
  return previous !== null && status?.phase === 'saved' ? SAVED_AGAIN_ANNOUNCEMENT : ''
}
