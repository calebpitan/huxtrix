'use client'

import * as AppDialog from '@/components/dialog/app-dialog'
import { Button } from '@/components/ui/button'
import { useCurrentBreakpoint } from '@/hooks/use-breakpoint'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

interface ConfirmPostDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The author confirmed: publish. The dialog closes itself. */
  onConfirm: () => void
  /** As the dialog has closed: prevent the default to keep focus where it is now */
  onCloseAutoFocus?: (event: Event) => void
  title?: string
  description?: string
  confirmLabel?: string
}

export function ConfirmPostDialog({
  open,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
  title = 'Post this?',
  description = 'Cancel leaves the draft as it is.',
  confirmLabel = 'Post',
}: ConfirmPostDialogProps) {
  const breakpoint = useCurrentBreakpoint()
  const ready = useMounted()

  const dialogType = ready && breakpoint !== 'base' ? 'float' : 'swipe'

  const handleConfirm = () => {
    onOpenChange(false)
    onConfirm()
  }

  return (
    <AppDialog.Root
      type={dialogType}
      open={open}
      title={title}
      description={description}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      SwipeContentProps={{ className: 'rounded-t-4xl' }}
      activeDetent={0.5}
    >
      <div className={cn('flex flex-col gap-4 sm:gap-6', { 'mb-5': dialogType === 'swipe' })}>
        <Button size="lg" variant="secondary" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button size="lg" onClick={handleConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </AppDialog.Root>
  )
}
