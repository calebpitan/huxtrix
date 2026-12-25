'use client'

import { type ChangeEvent, type DragEvent, useRef, useState } from 'react'

import { ImageIcon, X } from 'lucide-react'

import { ImageStatus } from '@/components/images/ImageStatus'
import { IMAGE_ACCEPT } from '@/components/images/accept'
import { Button } from '@/components/ui/button'
import { useCover } from '@/compositions/editor/use-cover'
import { cn } from '@/lib/utils'

export function PublishCoverField() {
  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const [dragging, setDragging] = useState(false)
  const browseRef = useRef<HTMLButtonElement>(null)
  const cover = useCover()
  const { view, src, canAdd } = cover

  const handleRemoveCover = () => {
    cover.remove()
    browseRef.current?.focus()
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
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
    cover.choose(event.dataTransfer.files?.[0])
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
              <img src={src} alt="" className="h-full w-full object-cover" onLoad={cover.loaded} />
            ) : null}
            <ImageStatus view={view} name="cover" onRetry={cover.retry} />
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
              onClick={() => inputRef.current?.click()}
            >
              {view ? 'Replace' : 'Browse files'}
            </Button>
          ) : null}
          {view && cover.canRemove ? (
            <Button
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
      </div>
    </section>
  )
}
