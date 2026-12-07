'use client'

import { type MouseEvent, type PointerEvent, type ReactNode, useEffect, useRef } from 'react'

import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const swipeThreshold = 48

interface ImageViewerProps {
  urls: string[]
  alt: string
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
}

export function ImageViewer(props: ImageViewerProps) {
  return createPortal(<ImageViewerDialog {...props} />, document.body)
}

function ImageViewerDialog({ urls, alt, index, onIndexChange, onClose }: ImageViewerProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const current = Math.min(Math.max(index, 0), Math.max(urls.length - 1, 0))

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
    const handleKeyDown = (event: KeyboardEvent) => {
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

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [current, onClose, onIndexChange, urls.length])

  function step(next: number) {
    onIndexChange(Math.min(Math.max(next, 0), urls.length - 1))
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (swiped.current) {
      swiped.current = false
      return
    }
    onClose()
  }

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as HTMLElement).closest('button')) return
    origin.current = { x: event.clientX, y: event.clientY }
  }

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!origin.current) return
    const dx = event.clientX - origin.current.x
    const dy = event.clientY - origin.current.y
    origin.current = null
    if (Math.abs(dx) < swipeThreshold || Math.abs(dx) <= Math.abs(dy)) return
    swiped.current = true
    step(dx < 0 ? current + 1 : current - 1)
  }

  const handlePreviousClick = () => {
    step(current - 1)
  }

  const handleNextClick = () => {
    step(current + 1)
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Image'}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 outline-none"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <ImageViewerPicture src={urls[current]} alt={alt ? `${alt} ${current + 1}` : ''} />
      <ImageViewerButton
        label="Previous image"
        className="left-4 top-1/2 -translate-y-1/2"
        disabled={current <= 0}
        onClick={handlePreviousClick}
      >
        <ChevronLeft />
      </ImageViewerButton>
      <ImageViewerButton
        label="Next image"
        className="right-4 top-1/2 -translate-y-1/2"
        disabled={current >= urls.length - 1}
        onClick={handleNextClick}
      >
        <ChevronRight />
      </ImageViewerButton>
      <ImageViewerButton label="Close" className="right-4 top-4" onClick={onClose}>
        <X />
      </ImageViewerButton>
    </div>
  )
}

interface ImageViewerPictureProps {
  src: string | undefined
  alt: string
}

function ImageViewerPicture({ src, alt }: ImageViewerPictureProps) {
  // A click on the picture is not a click on the backdrop.
  const handleClick = (event: MouseEvent<HTMLImageElement>) => {
    event.stopPropagation()
  }

  // blob: URLs are session previews. next/image does not render them.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      draggable={false}
      className="max-h-[calc(100vh-6rem)] max-w-[calc(100vw-8rem)] object-contain"
      onClick={handleClick}
    />
  )
}

interface ImageViewerButtonProps {
  label: string
  className: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}

function ImageViewerButton({
  label,
  className,
  disabled,
  onClick,
  children,
}: ImageViewerButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onClick()
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      className={cn('absolute rounded-full', className)}
      aria-label={label}
      disabled={disabled}
      onClick={handleClick}
    >
      {children}
    </Button>
  )
}
