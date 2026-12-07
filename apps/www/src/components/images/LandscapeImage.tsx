import { Plus, X } from 'lucide-react'

import { ImageFrame } from '@/components/images/ImageFrame'
import { Button } from '@/components/ui/button'

interface LandscapeImageProps {
  src: string
  alt: string
  onRemove?: () => void
  onAdd?: () => void
}

export function LandscapeImage({ src, alt, onRemove, onAdd }: LandscapeImageProps) {
  const handleRemoveClick = () => {
    onRemove?.()
  }

  const handleAddClick = () => {
    onAdd?.()
  }

  return (
    <ImageFrame>
      {/* blob: URLs are session previews. next/image does not render them. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="absolute inset-0 h-full w-full object-contain"
      />
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="bg-background/80 absolute right-2 top-2 z-10 rounded-full"
          aria-label="Remove image"
          onClick={handleRemoveClick}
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
          onClick={handleAddClick}
        >
          <Plus />
        </Button>
      )}
    </ImageFrame>
  )
}
