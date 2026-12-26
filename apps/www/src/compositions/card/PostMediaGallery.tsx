import { type ReactNode } from 'react'

import { cn } from '@/lib/utils'

const scrollFrom = 4

interface PostMediaGalleryProps {
  /** One address per image; `null` for one that cannot be drawn now, which shows an empty frame */
  urls: (string | null)[]
  /** Keys that follow each image when the list changes; the addresses when left out */
  keys?: string[]
  alt: string
  action?: (url: string | null, index: number) => ReactNode
  /** Drawn over an image's frame: its upload's state */
  overlay?: (index: number) => ReactNode
  /** An image has drawn, or failed to: a preview it replaced can go */
  onImageSettled?: (index: number) => void
  className?: string
}

/** A key per image that follows it when the list changes; a repeat gets its occurrence appended */
function occurrenceKeys(keys: string[]): string[] {
  const seen = new Map<string, number>()
  return keys.map((key) => {
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return occurrence === 0 ? key : `${key}#${occurrence}`
  })
}

export function PostMediaGallery({
  urls,
  keys,
  alt,
  action,
  overlay,
  onImageSettled,
  className,
}: PostMediaGalleryProps) {
  if (urls.length === 0) return null

  const tileKeys = keys ?? occurrenceKeys(urls.map((url) => url ?? 'empty'))
  const scrolling = urls.length > scrollFrom
  const single = urls.length === 1

  return (
    <div
      className={cn(
        'mt-2',
        scrolling
          ? 'flex snap-x snap-mandatory gap-2 overflow-x-auto'
          : single
            ? undefined
            : 'grid grid-cols-2 gap-2',
        className,
      )}
    >
      {urls.map((url, index) => {
        const shape = cn(
          'w-full rounded-lg',
          single || scrolling ? 'aspect-[4/3]' : 'aspect-square',
        )
        return (
          <div
            key={tileKeys[index]}
            className={cn(
              'relative overflow-hidden rounded-lg',
              scrolling && 'w-3/4 shrink-0 snap-start',
            )}
          >
            {url === null ? (
              <div className={cn(shape, 'bg-muted/40')} />
            ) : (
              // Previews and the image host: next/image does not render a preview.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={url}
                alt={alt ? `${alt} media ${index + 1}` : ''}
                className={cn(shape, 'object-cover')}
                onLoad={onImageSettled && (() => onImageSettled(index))}
                onError={onImageSettled && (() => onImageSettled(index))}
              />
            )}
            {overlay?.(index)}
            {action?.(url, index)}
          </div>
        )
      })}
    </div>
  )
}
