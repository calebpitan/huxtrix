'use client'

import { type ChangeEvent, type DragEvent, useRef, useState } from 'react'

import { ImageIcon, X } from 'lucide-react'

import { ImageAnnouncer } from '@/components/images/ImageAnnouncer'
import { ImageStatus } from '@/components/images/ImageStatus'
import { IMAGE_ACCEPT } from '@/components/images/accept'
import { Button } from '@/components/ui/button'
import { useCover } from '@/compositions/editor/use-cover'
import { cn } from '@/lib/utils'

import { PublishFieldProblems } from './PublishFieldProblems'
import { usePublishField } from './request'

/** What the author reads when a drop held more than the one cover */
export function oneCoverNote(extra: number): string {
  return `A post has one cover. ${extra} other ${extra === 1 ? "image wasn't" : "images weren't"} used.`
}

export function PublishCoverField() {
  const inputRef = useRef<HTMLInputElement>(null)
  const browseRef = useRef<HTMLButtonElement>(null)
  const { invalid, describedBy } = usePublishField('cover', () => browseRef.current?.focus())
  const dragDepthRef = useRef(0)
  const [dragging, setDragging] = useState(false)
  const removeRef = useRef<HTMLButtonElement>(null)
  const [extraDropped, setExtraDropped] = useState(0)
  const cover = useCover()
  const { view, src, canAdd } = cover
  const note = extraDropped > 0 ? oneCoverNote(extraDropped) : null

  const handleRemoveCover = () => {
    cover.remove()
    browseRef.current?.focus()
  }

  // Retry goes as the state leaves failed: focus stays with the cover, on its Remove.
  const handleRetryCover = (uploadId: string) => {
    ;(removeRef.current ?? browseRef.current)?.focus()
    cover.retry(uploadId)
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    setExtraDropped(0)
    cover.choose(event.target.files?.[0])
    event.target.value = ''
  }

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!canAdd) return
    dragDepthRef.current += 1
    setDragging(true)
  }

  const handleDragLeave = () => {
    dragDepthRef.current -= 1
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0
      setDragging(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)
    if (!canAdd) return
    const files = event.dataTransfer.files
    setExtraDropped(Math.max(0, (files?.length ?? 0) - 1))
    cover.choose(files?.[0])
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">
          Cover image <span className="text-muted-foreground text-sm font-normal">Optional</span>
        </h2>
        <p className="text-muted-foreground text-sm">Shown on feed cards and in Featured.</p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        disabled={!canAdd}
        onChange={handleChange}
      />

      <div
        onDragEnter={handleDragEnter}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center',
          dragging && 'border-foreground',
        )}
      >
        {view ? (
          <div className="bg-muted/40 relative aspect-video w-full overflow-hidden rounded-xl">
            {src ? (
              // Previews and the image host: next/image does not render a preview.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt=""
                className="h-full w-full object-cover"
                onLoad={cover.imageSettled}
                onError={cover.imageSettled}
              />
            ) : null}
            <ImageStatus view={view} name="cover" onRetry={handleRetryCover} />
          </div>
        ) : (
          <>
            <ImageIcon className="text-muted-foreground size-5" aria-hidden />
            <p className="text-sm font-medium">Drop an image here</p>
          </>
        )}

        <div className="flex items-center gap-2">
          {canAdd ? (
            <Button
              ref={browseRef}
              type="button"
              variant="outline"
              className="rounded-full"
              aria-label={view ? 'Replace cover' : undefined}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onClick={() => inputRef.current?.click()}
            >
              {view ? 'Replace' : 'Browse files'}
            </Button>
          ) : null}
          {view && cover.canRemove ? (
            <Button
              ref={removeRef}
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full"
              aria-label="Remove cover"
              onClick={handleRemoveCover}
            >
              <X />
            </Button>
          ) : null}
        </div>
        <p className="text-muted-foreground text-xs">16:9 works best</p>
        {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
      </div>
      <ImageAnnouncer
        images={cover.cover ? [{ ref: cover.cover, name: 'Cover' }] : []}
        note={note}
      />
      <PublishFieldProblems field="cover" />
    </section>
  )
}
