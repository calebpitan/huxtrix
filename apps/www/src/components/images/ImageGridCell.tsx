'use client'

import type { DragEvent } from 'react'

import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function ImageGridCell({
  url,
  label,
  size,
  dragging,
  dropTarget,
  onOpen,
  onRemove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  url: string
  label: string
  size: number
  dragging: boolean
  dropTarget: boolean
  onOpen: () => void
  onRemove?: () => void
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void
  onDrop?: (event: DragEvent<HTMLDivElement>) => void
  onDragEnd?: () => void
}) {
  return (
    <div
      className={cn('relative', dragging && 'opacity-50', dropTarget && 'ring-ring ring-2')}
      style={{ width: size, height: size }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <button
        type="button"
        draggable={!!onDragStart}
        className="focus-visible:ring-ring relative size-full min-h-0 min-w-0 overflow-hidden border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset"
        aria-label={label}
        onMouseDown={onDragStart ? undefined : (event) => event.preventDefault()}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={onOpen}
      >
        {/* blob: URLs are session previews. next/image does not render them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
      </button>
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="bg-background/80 absolute right-1 top-1 rounded-full"
          aria-label="Remove image"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
        >
          <X />
        </Button>
      )}
    </div>
  )
}
