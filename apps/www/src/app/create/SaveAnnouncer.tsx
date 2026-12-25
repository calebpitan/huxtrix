'use client'

import { useState } from 'react'

import { useSaveStatus } from '@/compositions/editor/TextEditorProvider'
import { SAVED_AGAIN_ANNOUNCEMENT, saveAlertCopy } from '@/compositions/editor/draft-save-copy'
import type { DraftSaveStatus } from '@/compositions/editor/draft-save-queue'

interface Announced {
  /** The trouble last announced (see `troubleKey`), or `null` */
  key: string | null
  /** Out of trouble, and "Saved" not said yet: said the first time the phase is `saved`. */
  recovering: boolean
  text: string
}

/**
 * The one thing a screen reader is told about saving: once when saving runs into trouble (a failed
 * request, offline, or a stop, worded as the notice words it), once more when a stop follows a
 * failure, and once when the page is saved again after trouble (the first `saved` once the trouble
 * has cleared, also when it cleared a moment before, while a newer change waited). Nothing while
 * the author types, and nothing for a retry. The visible status lines are not live regions.
 */
export function SaveAnnouncer() {
  const status = useSaveStatus()
  const key = troubleKey(status)
  const saved = status?.phase === 'saved'
  const [seen, setSeen] = useState<Announced>({ key: null, recovering: false, text: '' })

  // Derived from the status during render: React re-renders at once with the new state.
  if (key !== seen.key) {
    if (key !== null) {
      setSeen({ key, recovering: false, text: troubleText(status) })
    } else if (saved) {
      setSeen({ key, recovering: false, text: SAVED_AGAIN_ANNOUNCEMENT })
    } else {
      // Out of trouble, not saved yet (a newer change waits) or the draft was left: say nothing
      // now, and "Saved" when it is.
      setSeen({ key, recovering: status !== null, text: '' })
    }
  } else if (seen.recovering && saved) {
    setSeen({ key, recovering: false, text: SAVED_AGAIN_ANNOUNCEMENT })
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

function troubleText(status: DraftSaveStatus | null): string {
  if (!status?.trouble) return ''
  return saveAlertCopy(status.trouble, status.reason, { narrow: true })?.message ?? ''
}
