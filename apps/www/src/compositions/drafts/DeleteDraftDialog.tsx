'use client'

import * as AppDialog from '@/components/dialog/app-dialog'
import { Button } from '@/components/ui/button'
import { useCurrentBreakpoint } from '@/hooks/use-breakpoint'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

import { draftName } from './draft-label'
import type { DraftListItem } from './draft-list'

export interface DeleteDraftDialogProps {
  /** The draft to delete, or `null` while the dialog is closed */
  draft: DraftListItem | null
  onCancel: () => void
  onConfirm: (draft: DraftListItem) => void
  /**
   * Called as the dialog closes, to put focus back where it was: the dialog has no trigger of its
   * own to return it to. Prevent the event's default to move focus yourself.
   */
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * Asks before a draft is deleted, naming it: "Delete “On engines”?". A deleted draft cannot be
 * brought back. The dialog keeps focus inside while open and gives it back to the control that
 * opened it when it closes.
 */
export function DeleteDraftDialog({
  draft,
  onCancel,
  onConfirm,
  onCloseAutoFocus,
}: DeleteDraftDialogProps) {
  const breakpoint = useCurrentBreakpoint()
  const ready = useMounted()
  const dialogType = ready && breakpoint !== 'base' ? 'float' : 'swipe'
  const name = draft ? draftName(draft) : ''

  const handleOpenChange = (open: boolean) => {
    if (!open) onCancel()
  }
  const handleConfirm = () => {
    if (draft) onConfirm(draft)
  }

  return (
    <AppDialog.Root
      type={dialogType}
      open={draft !== null}
      title={`Delete ${name}?`}
      description="This can’t be undone."
      onOpenChange={handleOpenChange}
      SwipeContentProps={{ className: 'rounded-t-4xl' }}
      FloatContentProps={{ onCloseAutoFocus }}
      activeDetent={0.5}
    >
      <div className={cn('flex flex-col gap-4 sm:gap-6', { 'mb-5': dialogType === 'swipe' })}>
        <Button size="lg" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="lg" variant="destructive" onClick={handleConfirm}>
          Delete
        </Button>
      </div>
    </AppDialog.Root>
  )
}
