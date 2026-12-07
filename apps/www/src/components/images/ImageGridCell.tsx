'use client'

import type { DragEvent, MouseEvent } from 'react'

import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Under this cell size the 36px icon button covers too much of the picture.
const COMPACT_CELL = 120

interface ImageGridCellProps {
  index: number
  url: string
  label: string
  size: number
  dragging: boolean
  dropTarget: boolean
  onOpen: (index: number) => void
  onRemove?: (index: number) => void
  onDragStart?: (event: DragEvent<HTMLButtonElement>, index: number) => void
  onDragOver?: (event: DragEvent<HTMLDivElement>, index: number) => void
  onDrop?: (event: DragEvent<HTMLDivElement>, index: number) => void
  onDragEnd?: () => void
}

export function ImageGridCell({
  index,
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
}: ImageGridCellProps) {
  const compact = size < COMPACT_CELL

  const handleClick = () => {
    onOpen(index)
  }

  const handleMouseDown = (event: MouseEvent<HTMLButtonElement>) => {
    if (!onDragStart) event.preventDefault()
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>) => {
    onDragStart?.(event, index)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    onDragOver?.(event, index)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    onDrop?.(event, index)
  }

  const handleRemoveMouseDown = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
  }

  const handleRemoveClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onRemove?.(index)
  }

  return (
    <div
      className={cn('relative', dragging && 'opacity-50', dropTarget && 'ring-ring ring-2')}
      style={{ width: size, height: size }}
      onDragOver={onDragOver ? handleDragOver : undefined}
      onDrop={onDrop ? handleDrop : undefined}
    >
      <button
        type="button"
        draggable={!!onDragStart}
        className="focus-visible:ring-ring relative size-full min-h-0 min-w-0 overflow-hidden border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset"
        aria-label={label}
        onMouseDown={handleMouseDown}
        onDragStart={onDragStart ? handleDragStart : undefined}
        onDragEnd={onDragEnd}
        onClick={handleClick}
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
          className={cn(
            'bg-background/80 absolute rounded-full',
            compact ? 'right-0.5 top-0.5 size-6' : 'right-1 top-1',
          )}
          aria-label="Remove image"
          onMouseDown={handleRemoveMouseDown}
          onClick={handleRemoveClick}
        >
          <X className={compact ? 'size-3.5' : undefined} />
        </Button>
      )}
    </div>
  )
}
