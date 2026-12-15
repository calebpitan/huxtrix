import { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

type ErrorPanelProps = ComponentProps<'div'>

/**
 * The surface an error state sits in, inside the app shell. From `lg` up it is the rounded panel
 * that fills the main column. Below `lg` there is no panel: the content is centred in the space
 * between the app's top bar and bottom bar.
 */
export function ErrorPanel({ className, children, ...props }: ErrorPanelProps) {
  return (
    <div
      data-component="error-panel"
      className={cn(
        'flex min-h-[calc(100dvh-var(--topbar-height,var(--appbar-size-base))-var(--bottombar-height,0px))] w-full flex-col items-center justify-center px-2 py-6 sm:px-0',
        'lg:bg-muted/40 lg:min-h-[calc(100dvh-(--spacing(4)))] lg:flex-1 lg:rounded-3xl lg:px-[clamp(20px,4vw,48px)] lg:py-[clamp(28px,5vw,72px)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}
