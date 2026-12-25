'use client'

import { type DragEvent, type MouseEvent, type ReactNode, useState } from 'react'

import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Under this cell size the 36px icon button covers too much of the picture.
const COMPACT_CELL = 120

interface ImageGridCellProps {
  index: number
  /** `null` for an image that cannot be drawn now: the cell stays, empty, and does not open */
  url: string | null
  label: string
  /** Drawn over the cell: the image's upload state */
  overlay?: ReactNode
  /** The image has drawn, or failed to: a preview it replaced can go */
  onSettled?: (index: number) => void
  size: number
  dragging: boolean
  dropTarget: boolean
  onOpen: (index: number) => void
  onRemove?: (index: number) => void
  onDragStart?: (event: DragEvent<HTMLElement>, index: number) => void
  onDragOver?: (event: DragEvent<HTMLDivElement>, index: number) => void
  onDrop?: (event: DragEvent<HTMLDivElement>, index: number) => void
  onDragEnd?: () => void
}

export function ImageGridCell({
  index,
  url,
  label,
  overlay,
  onSettled,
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
  // The address that failed to draw (a refused file's preview): hidden, not a broken-image mark.
  const [broken, setBroken] = useState<string | null>(null)

  const handleRemove = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onRemove?.(index)
  }

  return (
    <div
      className={cn('relative', dragging && 'opacity-50', dropTarget && 'ring-ring ring-2')}
      style={{ width: size, height: size }}
      onDragOver={onDragOver && ((event) => onDragOver(event, index))}
      onDrop={onDrop && ((event) => onDrop(event, index))}
    >
      {url === null ? (
        // Nothing to open: the cell is not a control, but it still moves with the run.
        <div
          role="img"
          aria-label={label}
          draggable={!!onDragStart}
          className="relative size-full"
          onDragStart={onDragStart && ((event) => onDragStart(event, index))}
          onDragEnd={onDragEnd}
        />
      ) : (
        <button
          type="button"
          draggable={!!onDragStart}
          className="focus-visible:ring-ring relative size-full min-h-0 min-w-0 overflow-hidden border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset"
          aria-label={label}
          onMouseDown={onDragStart ? undefined : (event) => event.preventDefault()}
          onDragStart={onDragStart && ((event) => onDragStart(event, index))}
          onDragEnd={onDragEnd}
          onClick={() => onOpen(index)}
        >
          {/* Previews and the image host: next/image does not render a preview. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {broken === url ? null : (
            <img
              src={url}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
              onLoad={onSettled && (() => onSettled(index))}
              onError={() => {
                setBroken(url)
                onSettled?.(index)
              }}
            />
          )}
        </button>
      )}
      {overlay}
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            'bg-background/80 absolute rounded-full',
            compact ? 'right-0.5 top-0.5 size-6' : 'right-1 top-1',
          )}
          aria-label={`Remove ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={handleRemove}
        >
          <X className={compact ? 'size-3.5' : undefined} />
        </Button>
      )}
    </div>
  )
}
