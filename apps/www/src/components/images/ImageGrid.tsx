'use client'

import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { Plus } from 'lucide-react'

import { ImageFrame } from '@/components/images/ImageFrame'
import { ImageGridCell } from '@/components/images/ImageGridCell'
import { ImageViewer } from '@/components/images/ImageViewer'
import { IMAGE_GRID_GAP, imageGridLayout } from '@/components/images/image-grid-layout'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface ImageGridProps {
  /** One address per image; `null` for one that cannot be drawn now */
  urls: (string | null)[]
  /** Keys that follow each image when the grid is reordered; built from the addresses if left out */
  keys?: string[]
  alt: string
  /**
   * The number the first cell goes by, "Image 3": a run of images inside a longer document counts
   * from its place there. 1 when left out.
   */
  firstPlace?: number
  /** Drawn over a cell: its image's upload state */
  overlay?: (index: number) => ReactNode
  /** An image has drawn, or failed to: a preview it replaced can go */
  onImageSettled?: (index: number) => void
  /** Whether a cell offers Remove; every cell does when left out */
  removable?: (index: number) => boolean
  onRemove?: (index: number) => void
  onAdd?: () => void
  onMove?: (from: number, to: number) => void
}

/**
 * A key for each URL that follows the image when the grid is reordered. The same URL can appear
 * twice, such as when an image block is pasted again, so a repeat gets its occurrence appended.
 */
function imageGridKeys(urls: string[]): string[] {
  const seen = new Map<string, number>()

  return urls.map((url) => {
    const occurrence = seen.get(url) ?? 0
    seen.set(url, occurrence + 1)
    return occurrence === 0 ? url : `${url}#${occurrence}`
  })
}

export function ImageGrid({
  urls,
  keys: givenKeys,
  alt,
  firstPlace = 1,
  overlay,
  onImageSettled,
  removable,
  onRemove,
  onAdd,
  onMove,
}: ImageGridProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const dragFromRef = useRef<number | null>(null)
  const suppressClickRef = useRef(false)
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const handleClose = useCallback(() => setIndex(null), [])

  useEffect(() => {
    const node = frameRef.current
    if (!node) return

    const measure = () => {
      setBox({ width: node.clientWidth, height: node.clientHeight })
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const layout =
    box && box.width > 0 && box.height > 0
      ? imageGridLayout(box.width, box.height, urls.length)
      : null

  const keys = givenKeys ?? imageGridKeys(urls.map((url) => url ?? 'empty'))
  // The viewer shows the images that draw; a cell's place among them is its index there.
  const drawn = urls.filter((url): url is string => url !== null)

  const handleOpen = (cell: number) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    setIndex(urls.slice(0, cell).filter((url) => url !== null).length)
  }

  const handleDragStart = (event: DragEvent<HTMLElement>, cell: number) => {
    event.stopPropagation()
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(cell))
    dragFromRef.current = cell
    suppressClickRef.current = true
    setDragging(cell)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>, cell: number) => {
    event.preventDefault()
    event.stopPropagation()
    setOver(cell)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>, cell: number) => {
    event.preventDefault()
    event.stopPropagation()
    const from = dragFromRef.current
    dragFromRef.current = null
    setDragging(null)
    setOver(null)
    if (from === null || from === cell) return
    onMove?.(from, cell)
  }

  const handleDragEnd = () => {
    // A cancelled drag, or a drop back on the same cell, does not re-render the grid, and no
    // click follows a native drag. Clear the flag after any click the drop itself may still
    // dispatch, so the next real click opens the viewer.
    setTimeout(() => {
      suppressClickRef.current = false
    }, 0)
    dragFromRef.current = null
    setDragging(null)
    setOver(null)
  }

  return (
    <ImageFrame ref={frameRef}>
      {layout && layout.cell > 0 && (
        <div
          className={cn(
            'absolute inset-0',
            layout.scroll ? 'overflow-y-auto overscroll-contain' : 'grid place-content-center',
          )}
        >
          <div
            className={cn('grid', layout.scroll && 'w-full justify-center')}
            style={{
              gridTemplateColumns: `repeat(${layout.columns}, ${layout.cell}px)`,
              gridTemplateRows: `repeat(${layout.rows}, ${layout.cell}px)`,
              gap: IMAGE_GRID_GAP,
            }}
          >
            {urls.map((url, cell) => (
              <ImageGridCell
                key={keys[cell]}
                index={cell}
                url={url}
                label={alt ? `${alt} ${cell + firstPlace}` : `Image ${cell + firstPlace}`}
                overlay={overlay?.(cell)}
                onSettled={onImageSettled}
                size={layout.cell}
                dragging={dragging === cell}
                dropTarget={over === cell && dragging !== null && dragging !== cell}
                onOpen={handleOpen}
                onRemove={removable && !removable(cell) ? undefined : onRemove}
                onDragStart={onMove ? handleDragStart : undefined}
                onDragOver={onMove ? handleDragOver : undefined}
                onDrop={onMove ? handleDrop : undefined}
                onDragEnd={handleDragEnd}
              />
            ))}
          </div>
        </div>
      )}
      {onAdd && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="bg-background/80 absolute bottom-2 right-2 z-10 rounded-full"
          aria-label="Add images"
          onClick={onAdd}
        >
          <Plus />
        </Button>
      )}
      {index !== null && (
        <ImageViewer
          urls={drawn}
          alt={alt}
          index={index}
          onIndexChange={setIndex}
          onClose={handleClose}
        />
      )}
    </ImageFrame>
  )
}
