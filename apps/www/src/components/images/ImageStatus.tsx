'use client'

import { RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { ImageView } from '@/lib/uploads/images'
import { uploadActions } from '@/lib/uploads/session'
import { cn } from '@/lib/utils'

/** The lines an image shows when it is not drawn from the session, by phase */
export const IMAGE_STATUS_TEXT = {
  queued: 'Waiting to upload…',
  processing: 'Processing…',
  canceled: 'Upload canceled.',
  missing: 'This image is no longer available.',
  unknown: "This image can't be shown right now.",
  foreign: "This image isn't uploaded and won't be kept.",
} as const

export interface ImageStatusProps {
  view: ImageView
  /** Names the image in the controls and the progress bar: "cover", "image 2" */
  name: string
  /** Retry was pressed. The button goes as the state leaves; the surface moves focus. */
  onRetry?: (uploadId: string) => void
  /** `compact` for a small tile: the line is left to the label and only the controls show */
  compact?: boolean
  className?: string
}

/**
 * What an image says over its frame: the upload's progress, processing, why it failed and Retry,
 * or why a stored one cannot be drawn. Nothing for an image that draws. The lines are plain text:
 * the surface's one `ImageAnnouncer` says each failure once. The progress bar has a value while
 * bytes are sent and none while the server processes them.
 */
export function ImageStatus({ view, name, onRetry, compact, className }: ImageStatusProps) {
  const body = statusBody(view, name, onRetry, compact)
  if (!body) return null
  return (
    <div
      className={cn(
        'bg-background/80 absolute inset-x-0 bottom-0 flex flex-col gap-2 p-2 text-xs',
        className,
      )}
    >
      {body}
    </div>
  )
}

function statusBody(
  view: ImageView,
  name: string,
  onRetry: ImageStatusProps['onRetry'],
  compact: boolean | undefined,
) {
  switch (view.phase) {
    case 'stored':
      return null
    case 'missing':
    case 'unknown':
    case 'foreign':
      return <p>{IMAGE_STATUS_TEXT[view.phase]}</p>
    case 'upload':
      break
  }

  const { uploadId, upload } = view
  const retry =
    onRetry && uploadActions(upload).retry ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start rounded-full"
        aria-label={`Retry ${name}`}
        onClick={() => onRetry(uploadId)}
      >
        <RotateCcw aria-hidden />
        {compact ? null : 'Retry'}
      </Button>
    ) : null

  switch (upload.phase) {
    case 'ready':
    case 'checking':
      return null
    case 'queued':
      return compact ? null : <p>{IMAGE_STATUS_TEXT.queued}</p>
    case 'uploading': {
      const percent = Math.round(upload.progress * 100)
      return (
        <div
          role="progressbar"
          aria-label={`Uploading ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
        >
          <div className="bg-foreground h-full" style={{ width: `${percent}%` }} />
        </div>
      )
    }
    case 'processing':
      return (
        <>
          <div
            role="progressbar"
            aria-label={`Processing ${name}`}
            className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
          >
            <div className="bg-foreground/60 h-full w-full motion-safe:animate-pulse" />
          </div>
          {compact ? null : <p>{IMAGE_STATUS_TEXT.processing}</p>}
        </>
      )
    case 'waiting-for-draft':
      return (
        <>
          <p>{upload.message}</p>
          {retry}
        </>
      )
    case 'failed':
      return (
        <>
          <p>{upload.message}</p>
          {retry}
        </>
      )
    case 'canceled':
      return (
        <>
          {compact ? null : <p>{IMAGE_STATUS_TEXT.canceled}</p>}
          {retry}
        </>
      )
  }
}
