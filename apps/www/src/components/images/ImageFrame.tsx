import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

export function ImageFrame({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'bg-muted/40 relative aspect-[4/3] w-full overflow-hidden rounded-lg',
        className,
      )}
      {...props}
    />
  )
}
