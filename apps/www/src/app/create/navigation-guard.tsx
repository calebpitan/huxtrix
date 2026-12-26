'use client'

import { useRef, useState } from 'react'

import { useNavigationGuard } from 'next-navigation-guard'

import * as AppDialog from '@/components/dialog/app-dialog'
import { Button } from '@/components/ui/button'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
import {
  LEAVE_IMAGES_DIALOG_COPY,
  leaveDialogCopy,
  leaveImagesCopy,
} from '@/compositions/editor/draft-save-copy'
import type { ImageLeaveRisk } from '@/compositions/editor/live-images'
import { useCurrentBreakpoint } from '@/hooks/use-breakpoint'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

/** How long "Try again" waits for every draft's save before it says it still failed. */
export const LEAVE_FLUSH_TIMEOUT_MS = 10_000

function staysInCreate(to: string) {
  try {
    const path = new URL(to, 'http://localhost').pathname
    return path === '/create' || path.startsWith('/create/')
  } catch {
    return false
  }
}

/**
 * Asks before leaving only when work would be lost, in any of the layout's drafts:
 *
 * - Closing or reloading the tab: the browser's own prompt, when a save sent now with keepalive
 *   might not get through (`DraftStore.leaveRisk('close')`). Otherwise the layout's `pagehide`
 *   flush sends it.
 * - Leaving the create routes in the app: this dialog, when something unsaved cannot be sent now
 *   (`leaveRisk('navigate')`). Otherwise the guard lets go, and the layout's unmount flushes every
 *   draft.
 *
 * The dialog's words, chosen as it opens, in this order:
 *
 * 1. An image a draft shows that is not ready (`DraftStore.imageLeaveRisk`): leaving cancels one on
 *    its way, and one that failed was never added. The dialog says so and offers Keep editing and
 *    Leave: Try again cannot save a picture. Also when every text is copied on the device: no copy
 *    holds an image that has not finished uploading. The description names the unsaved text too
 *    only when some of it is not copied.
 * 2. Every session at risk has its recovery copy written (`DraftStore.leaveRiskOnDevice`, #73):
 *    "Saved on this device only", with Try again and Leave.
 * 3. Otherwise: "Unsaved changes will be lost", with Try again and Leave anyway.
 */
export function CreateNavigationGuard() {
  const store = useDraftStore()
  // What had focus when the author tried to leave (the link they followed): the prompt has no
  // trigger of its own, so focus goes back there when it closes and the author stays.
  const openerRef = useRef<HTMLElement | null>(null)
  const guard = useNavigationGuard({
    enabled: ({ to, type }) => {
      if (type === 'beforeunload') return store.leaveRisk('close')
      const asks = !staysInCreate(to) && store.leaveRisk('navigate')
      if (asks) {
        openerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
      }
      return asks
    },
  })

  const [isPresented, setIsPresented] = useState(() => guard.active)
  const [saving, setSaving] = useState(false)
  const [stillFailing, setStillFailing] = useState(false)
  const ready = useMounted()

  const breakpoint = useCurrentBreakpoint()
  const dialogType = ready && breakpoint !== 'base' ? 'float' : 'swipe'

  // What was at risk when the dialog opened: its words follow it.
  const [risk, setRisk] = useState<{
    images: ImageLeaveRisk
    saves: boolean
    onDevice: boolean
  } | null>(null)

  if (guard.active !== isPresented) {
    setIsPresented(guard.active)
    setStillFailing(false)
    if (guard.active) {
      setRisk({
        images: store.imageLeaveRisk(),
        saves: store.saveLeaveRisk('navigate'),
        onDevice: store.leaveRiskOnDevice(),
      })
    }
  }

  const handleOpenChange = (open: boolean) => {
    guard.reject()
    setIsPresented(open)
  }

  const handleTryAgain = async () => {
    setSaving(true)
    const result = await store.flushAll({ timeoutMs: LEAVE_FLUSH_TIMEOUT_MS })
    setSaving(false)
    if (!result.ok) {
      setStillFailing(true)
      return
    }
    setIsPresented(false)
    guard.accept()
  }

  const handleCloseAutoFocus = (event: Event) => {
    const opener = openerRef.current
    openerRef.current = null
    if (!opener?.isConnected) return
    event.preventDefault()
    opener.focus()
  }

  const handleLeave = () => {
    setIsPresented(false)
    guard.accept()
  }

  const images = risk && risk.images.uploading + risk.images.failed > 0 ? risk.images : null
  const saves = leaveDialogCopy(risk?.onDevice ?? false)
  // Text copied on this device is not lost by leaving: then only the pictures are named.
  const textLost = (risk?.saves ?? false) && !(risk?.onDevice ?? false)
  const copy = images ? leaveImagesCopy({ ...images, saves: textLost }) : saves

  return (
    <AppDialog.Root
      type={dialogType}
      open={isPresented}
      title={copy.title}
      description={copy.description}
      onOpenChange={handleOpenChange}
      onCloseAutoFocus={handleCloseAutoFocus}
      SwipeContentProps={{ className: 'rounded-t-4xl' }}
      activeDetent={0.5}
    >
      <div className={cn('flex flex-col gap-4 sm:gap-6', { 'mb-5': dialogType === 'swipe' })}>
        {stillFailing && (
          <p role="alert" className="text-destructive text-sm">
            {saves.stillFailing}
          </p>
        )}
        {images ? (
          <Button size="lg" variant="secondary" onClick={() => handleOpenChange(false)}>
            {LEAVE_IMAGES_DIALOG_COPY.keepEditing}
          </Button>
        ) : (
          <Button
            size="lg"
            variant="secondary"
            disabled={saving}
            onClick={() => void handleTryAgain()}
          >
            {saves.tryAgain}
          </Button>
        )}
        <Button className="text-red-500" size="lg" variant="secondary" onClick={handleLeave}>
          {images ? LEAVE_IMAGES_DIALOG_COPY.leave : saves.leave}
        </Button>
      </div>
    </AppDialog.Root>
  )
}
