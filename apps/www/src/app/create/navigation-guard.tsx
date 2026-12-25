'use client'

import { useRef, useState } from 'react'

import { useNavigationGuard } from 'next-navigation-guard'

import * as AppDialog from '@/components/dialog/app-dialog'
import { Button } from '@/components/ui/button'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
import { leaveDialogCopy } from '@/compositions/editor/draft-save-copy'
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
  // Whether every draft at risk has its recovery copy written, as the prompt opens (#73).
  const [allOnDevice, setAllOnDevice] = useState(() => guard.active && store.leaveRiskOnDevice())
  const ready = useMounted()

  const breakpoint = useCurrentBreakpoint()
  const dialogType = ready && breakpoint !== 'base' ? 'float' : 'swipe'

  if (guard.active !== isPresented) {
    setIsPresented(guard.active)
    setStillFailing(false)
    if (guard.active) setAllOnDevice(store.leaveRiskOnDevice())
  }
  const copy = leaveDialogCopy(allOnDevice)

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
            {copy.stillFailing}
          </p>
        )}
        <Button
          size="lg"
          variant="secondary"
          disabled={saving}
          onClick={() => void handleTryAgain()}
        >
          {copy.tryAgain}
        </Button>
        <Button className="text-red-500" size="lg" variant="secondary" onClick={handleLeave}>
          {copy.leave}
        </Button>
      </div>
    </AppDialog.Root>
  )
}
