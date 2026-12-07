'use client'

import { useEffect, useRef } from 'react'

import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/button'

const swipeThreshold = 48

export function ImageViewer({
  urls,
  alt,
  index,
  onIndexChange,
  onClose,
}: {
  urls: string[]
  alt: string
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const current = Math.min(Math.max(index, 0), Math.max(urls.length - 1, 0))
  const atStart = current <= 0
  const atEnd = current >= urls.length - 1

  useEffect(() => {
    dialogRef.current?.focus()
    const { overflow, overflowX, overflowY } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      document.body.style.overflowX = overflowX
      document.body.style.overflowY = overflowY
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'ArrowLeft') onIndexChange(Math.max(0, current - 1))
      else onIndexChange(Math.min(urls.length - 1, current + 1))
    }

    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [current, onClose, onIndexChange, urls.length])

  function step(next: number) {
    onIndexChange(Math.min(Math.max(next, 0), urls.length - 1))
  }

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Image'}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 outline-none"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        if (swiped.current) {
          swiped.current = false
          return
        }
        onClose()
      }}
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return
        if ((event.target as HTMLElement).closest('button')) return
        origin.current = { x: event.clientX, y: event.clientY }
      }}
      onPointerUp={(event) => {
        if (!origin.current) return
        const dx = event.clientX - origin.current.x
        const dy = event.clientY - origin.current.y
        origin.current = null
        if (Math.abs(dx) < swipeThreshold || Math.abs(dx) <= Math.abs(dy)) return
        swiped.current = true
        step(dx < 0 ? current + 1 : current - 1)
      }}
    >
      {/* blob: URLs are session previews. next/image does not render them. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={urls[current]}
        alt={alt ? `${alt} ${current + 1}` : ''}
        draggable={false}
        className="max-h-[calc(100vh-6rem)] max-w-[calc(100vw-8rem)] object-contain"
        onClick={(event) => event.stopPropagation()}
      />
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full"
        aria-label="Previous image"
        disabled={atStart}
        onClick={(event) => {
          event.stopPropagation()
          step(current - 1)
        }}
      >
        <ChevronLeft />
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full"
        aria-label="Next image"
        disabled={atEnd}
        onClick={(event) => {
          event.stopPropagation()
          step(current + 1)
        }}
      >
        <ChevronRight />
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="absolute right-4 top-4 rounded-full"
        aria-label="Close"
        onClick={(event) => {
          event.stopPropagation()
          onClose()
        }}
      >
        <X />
      </Button>
    </div>,
    document.body,
  )
}
