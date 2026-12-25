'use client'

import { type ReactNode, useState } from 'react'

import { Plus, X } from 'lucide-react'

import { ImageFrame } from '@/components/images/ImageFrame'
import { Button } from '@/components/ui/button'

interface LandscapeImageProps {
  /** `null` for an image that cannot be drawn now: the frame stays, empty */
  src: string | null
  alt: string
  /** Names the image in its controls */
  name?: string
  /** Drawn over the frame: the image's upload state */
  overlay?: ReactNode
  /** The image has drawn, or failed to: a preview it replaced can go */
  onSettled?: () => void
  onRemove?: () => void
  onAdd?: () => void
}

export function LandscapeImage({
  src,
  alt,
  name = 'image',
  overlay,
  onSettled,
  onRemove,
  onAdd,
}: LandscapeImageProps) {
  // The address that failed to draw (a refused file's preview): hidden, not a broken-image mark.
  const [broken, setBroken] = useState<string | null>(null)

  return (
    <ImageFrame>
      {src === null || src === broken ? null : (
        // Previews and the image host: next/image does not render a preview.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain"
          onLoad={onSettled}
          onError={() => {
            setBroken(src)
            onSettled?.()
          }}
        />
      )}
      {overlay}
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="bg-background/80 absolute right-2 top-2 z-10 rounded-full"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
        >
          <X />
        </Button>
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
    </ImageFrame>
  )
}
