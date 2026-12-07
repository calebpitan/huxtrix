'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { Plus } from 'lucide-react'

import { ImageFrame } from '@/components/images/ImageFrame'
import { ImageGridCell } from '@/components/images/ImageGridCell'
import { ImageViewer } from '@/components/images/ImageViewer'
import { IMAGE_GRID_GAP, imageGridLayout } from '@/components/images/image-grid-layout'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function ImageGrid({
  urls,
  alt,
  onRemove,
  onAdd,
  onMove,
}: {
  urls: string[]
  alt: string
  onRemove?: (index: number) => void
  onAdd?: () => void
  onMove?: (from: number, to: number) => void
}) {
  const frameRef = useRef<HTMLDivElement>(null)
  const dragFrom = useRef<number | null>(null)
  const suppressClick = useRef(false)
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const close = useCallback(() => setIndex(null), [])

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
                key={`${url}-${cell}`}
                url={url}
                label={alt ? `${alt} ${cell + 1}` : `Image ${cell + 1}`}
                size={layout.cell}
                dragging={dragging === cell}
                dropTarget={over === cell && dragging !== null && dragging !== cell}
                onOpen={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false
                    return
                  }
                  setIndex(cell)
                }}
                onRemove={onRemove ? () => onRemove(cell) : undefined}
                onDragStart={
                  onMove
                    ? (event) => {
                        event.stopPropagation()
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', String(cell))
                        dragFrom.current = cell
                        suppressClick.current = true
                        setDragging(cell)
                      }
                    : undefined
                }
                onDragOver={
                  onMove
                    ? (event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        setOver(cell)
                      }
                    : undefined
                }
                onDrop={
                  onMove
                    ? (event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        const from = dragFrom.current
                        dragFrom.current = null
                        setDragging(null)
                        setOver(null)
                        if (from === null || from === cell) return
                        onMove(from, cell)
                      }
                    : undefined
                }
                onDragEnd={() => {
                  // A cancelled drag, or a drop back on the same cell, does not re-render the
                  // grid, and no click follows a native drag. Clear the flag after any click the
                  // drop itself may still dispatch, so the next real click opens the viewer.
                  setTimeout(() => {
                    suppressClick.current = false
                  }, 0)
                  dragFrom.current = null
                  setDragging(null)
                  setOver(null)
                }}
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
        <ImageViewer urls={urls} alt={alt} index={index} onIndexChange={setIndex} onClose={close} />
      )}
    </ImageFrame>
  )
}
