'use client'

import { useState } from 'react'

import { useNavigationGuard } from 'next-navigation-guard'

import * as AppDialog from '@/components/dialog/app-dialog'
import { Button } from '@/components/ui/button'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'
import { LEAVE_DIALOG_COPY } from '@/compositions/editor/draft-save-copy'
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
  const guard = useNavigationGuard({
    enabled: ({ to, type }) =>
      type === 'beforeunload'
        ? store.leaveRisk('close')
        : !staysInCreate(to) && store.leaveRisk('navigate'),
  })

  const [isPresented, setIsPresented] = useState(() => guard.active)
  const [saving, setSaving] = useState(false)
  const [stillFailing, setStillFailing] = useState(false)
  const ready = useMounted()

  const breakpoint = useCurrentBreakpoint()
  const dialogType = ready && breakpoint !== 'base' ? 'float' : 'swipe'

  if (guard.active !== isPresented) {
    setIsPresented(guard.active)
    setStillFailing(false)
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

  const handleLeave = () => {
    setIsPresented(false)
    guard.accept()
  }

  return (
    <AppDialog.Root
      type={dialogType}
      open={isPresented}
      title={LEAVE_DIALOG_COPY.title}
      description={LEAVE_DIALOG_COPY.description}
      onOpenChange={handleOpenChange}
      SwipeContentProps={{ className: 'rounded-t-4xl' }}
      activeDetent={0.5}
    >
      <div className={cn('flex flex-col gap-4 sm:gap-6', { 'mb-5': dialogType === 'swipe' })}>
        {stillFailing && (
          <p role="alert" className="text-destructive text-sm">
            {LEAVE_DIALOG_COPY.stillFailing}
          </p>
        )}
        <Button
          size="lg"
          variant="secondary"
          disabled={saving}
          onClick={() => void handleTryAgain()}
        >
          {LEAVE_DIALOG_COPY.tryAgain}
        </Button>
        <Button className="text-red-500" size="lg" variant="secondary" onClick={handleLeave}>
          {LEAVE_DIALOG_COPY.leave}
        </Button>
      </div>
    </AppDialog.Root>
  )
}
