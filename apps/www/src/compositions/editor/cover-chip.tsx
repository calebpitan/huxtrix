'use client'

import { type ChangeEvent, useRef } from 'react'

import { ImageIcon, X } from 'lucide-react'

import { ImageAnnouncer } from '@/components/images/ImageAnnouncer'
import { IMAGE_STATUS_TEXT } from '@/components/images/ImageStatus'
import { IMAGE_ACCEPT } from '@/components/images/accept'
import { Button } from '@/components/ui/button'
import { uploadActions } from '@/lib/uploads/session'
import { cn } from '@/lib/utils'

import { useCover } from './use-cover'

/** A short line for the chip: what the cover is doing, when it is not simply shown */
function chipLine(view: NonNullable<ReturnType<typeof useCover>['view']>): string | null {
  if (view.phase === 'missing' || view.phase === 'unknown' || view.phase === 'foreign') {
    return IMAGE_STATUS_TEXT[view.phase]
  }
  if (view.phase !== 'upload') return null
  const upload = view.upload
  switch (upload.phase) {
    case 'uploading':
      return `Uploading ${Math.round(upload.progress * 100)}%`
    case 'processing':
      return IMAGE_STATUS_TEXT.processing
    case 'queued':
      return IMAGE_STATUS_TEXT.queued
    case 'failed':
    case 'waiting-for-draft':
      return upload.message
    case 'canceled':
      return IMAGE_STATUS_TEXT.canceled
    default:
      return null
  }
}

/**
 * The line is the progress bar while the cover uploads; otherwise plain text, which the chip's
 * announcer says once
 */
function lineRole(
  busy: 'uploading' | 'processing' | null,
  view: ReturnType<typeof useCover>['view'],
) {
  if (busy === 'uploading' && view?.phase === 'upload' && view.upload.phase === 'uploading') {
    return {
      role: 'progressbar',
      'aria-label': 'Uploading cover',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': Math.round(view.upload.progress * 100),
    } as const
  }
  if (busy === 'processing')
    return { role: 'progressbar', 'aria-label': 'Processing cover' } as const
  return {}
}

export function CoverChip() {
  const inputRef = useRef<HTMLInputElement>(null)
  const chipRef = useRef<HTMLButtonElement>(null)
  const removeRef = useRef<HTMLButtonElement>(null)
  const cover = useCover()
  const { view, src } = cover
  const line = view ? chipLine(view) : null
  const failed = view?.phase === 'upload' && view.upload.phase === 'failed'
  const busy =
    view?.phase === 'upload' &&
    (view.upload.phase === 'uploading' || view.upload.phase === 'processing')
      ? view.upload.phase
      : null
  const retryable = view?.phase === 'upload' && uploadActions(view.upload).retry

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    cover.choose(event.target.files?.[0])
    event.target.value = ''
  }

  const handleRemoveCover = () => {
    cover.remove()
    chipRef.current?.focus()
  }

  // Retry goes as the state leaves failed: focus stays with the cover, on its Remove.
  const handleRetryCover = () => {
    if (view?.phase !== 'upload') return
    ;(removeRef.current ?? chipRef.current)?.focus()
    cover.retry(view.uploadId)
  }

  const announcer = (
    <ImageAnnouncer images={cover.cover ? [{ ref: cover.cover, name: 'Cover' }] : []} />
  )

  if (!view && !cover.canAdd) return announcer

  return (
    <div className="flex items-center gap-1">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={handleChange}
      />
      <Button
        ref={chipRef}
        variant="outline"
        size="lg"
        className={cn(
          'rounded-full bg-transparent shadow-none dark:bg-transparent',
          !view && 'border-dashed',
          failed && 'border-destructive',
        )}
        aria-label={view ? 'Replace cover' : undefined}
        disabled={!cover.canAdd}
        onClick={() => inputRef.current?.click()}
      >
        {view ? (
          src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt=""
              className="h-6 w-10 rounded-full object-cover"
              onLoad={cover.imageSettled}
              onError={cover.imageSettled}
            />
          ) : (
            <ImageIcon />
          )
        ) : (
          <>
            <ImageIcon />
            Add cover
          </>
        )}
      </Button>
      {line ? (
        <span
          className="text-muted-foreground text-xs motion-safe:data-[busy=processing]:animate-pulse"
          data-busy={busy ?? undefined}
          {...lineRole(busy, view)}
        >
          {line}
        </span>
      ) : null}
      {retryable ? (
        <Button variant="ghost" size="sm" aria-label="Retry cover" onClick={handleRetryCover}>
          Retry
        </Button>
      ) : null}
      {view && cover.canRemove ? (
        <Button
          ref={removeRef}
          variant="ghost"
          size="icon"
          aria-label="Remove cover"
          onClick={handleRemoveCover}
        >
          <X />
        </Button>
      ) : null}
      {announcer}
    </div>
  )
}
