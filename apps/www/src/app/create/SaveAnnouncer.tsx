'use client'

import { useState } from 'react'

import { useOnDevice, useSaveStatus } from '@/compositions/editor/TextEditorProvider'
import {
  ON_DEVICE_WORD,
  SAVED_AGAIN_ANNOUNCEMENT,
  saveAlertCopy,
  showsOnDevice,
} from '@/compositions/editor/draft-save-copy'
import type { DraftSaveStatus } from '@/compositions/editor/draft-save-queue'

interface Announced {
  /** The trouble last announced (see `troubleKey`), or `null` */
  key: string | null
  /** Out of trouble, and "Saved" not said yet: said the first time the phase is `saved`. */
  recovering: boolean
  /** "Saved on this device" was said in this trouble (#73): once per episode, however often it turns */
  onDeviceSaid: boolean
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
  const onDevice = useOnDevice()
  const key = troubleKey(status)
  const saved = status?.phase === 'saved'
  const [seen, setSeen] = useState<Announced>({
    key: null,
    recovering: false,
    onDeviceSaid: false,
    text: '',
  })
  const deviceNow = status !== null && showsOnDevice(status, onDevice)

  // Derived from the status during render: React re-renders at once with the new state.
  if (key !== seen.key) {
    if (key !== null) {
      setSeen({
        key,
        recovering: false,
        onDeviceSaid: deviceNow,
        text: troubleText(status, onDevice),
      })
    } else if (saved) {
      setSeen({ key, recovering: false, onDeviceSaid: false, text: SAVED_AGAIN_ANNOUNCEMENT })
    } else {
      // Out of trouble, not saved yet (a newer change waits) or the draft was left: say nothing
      // now, and "Saved" when it is.
      setSeen({ key, recovering: status !== null, onDeviceSaid: false, text: '' })
    }
  } else if (seen.recovering && saved) {
    setSeen({ key, recovering: false, onDeviceSaid: false, text: SAVED_AGAIN_ANNOUNCEMENT })
  } else if (key !== null && deviceNow && !seen.onDeviceSaid) {
    // The copy was written during the trouble: said once, not again when a keystroke turns it off.
    setSeen({ ...seen, onDeviceSaid: true, text: ON_DEVICE_WORD })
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

function troubleText(status: DraftSaveStatus | null, onDevice: boolean): string {
  if (!status?.trouble) return ''
  return saveAlertCopy(status.trouble, status.reason, { narrow: true, onDevice })?.message ?? ''
}
