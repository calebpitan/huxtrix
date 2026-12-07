import { type ReactNode } from 'react'

import { cn } from '@/lib/utils'

const scrollFrom = 4

interface PostMediaGalleryProps {
  urls: string[]
  alt: string
  action?: (url: string, index: number) => ReactNode
  className?: string
}

export function PostMediaGallery({ urls, alt, action, className }: PostMediaGalleryProps) {
  if (urls.length === 0) return null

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
      {urls.map((url, index) => (
        <div key={url} className={cn('relative', scrolling && 'w-3/4 shrink-0 snap-start')}>
          {/* blob: URLs are session previews. next/image does not render them. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={alt ? `${alt} media ${index + 1}` : ''}
            className={cn(
              'w-full rounded-lg object-cover',
              single || scrolling ? 'aspect-[4/3]' : 'aspect-square',
            )}
          />
          {action?.(url, index)}
        </div>
      ))}
    </div>
  )
}
