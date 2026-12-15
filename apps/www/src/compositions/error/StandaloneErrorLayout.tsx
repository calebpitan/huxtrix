import { ReactNode } from 'react'

interface StandaloneErrorLayoutProps {
  children: ReactNode
}

/**
 * The page for an error with no app shell (global-error): the wordmark header and a raised card,
 * centred, around `children`. A plain `<a>` reloads the app instead of navigating inside a broken
 * one.
 */
export function StandaloneErrorLayout({ children }: StandaloneErrorLayoutProps) {
  return (
    <div
      data-component="standalone-error-layout"
      className="bg-background text-foreground flex min-h-dvh w-full flex-col px-[clamp(20px,4vw,48px)] py-8 font-sans"
    >
      <header className="flex items-center">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full reload is the point */}
        <a
          href="/"
          className="text-foreground text-[22px] font-bold leading-[1.3] tracking-[-0.02em]"
        >
          Huxtrix
        </a>
      </header>

      <main className="flex flex-1 items-center justify-center py-10">
        <div className="bg-muted/40 flex w-full max-w-[540px] flex-col items-center rounded-[32px] px-[clamp(24px,5vw,48px)] py-12 sm:[&_[data-slot=error-state-title]]:text-4xl">
          {children}
        </div>
      </main>
    </div>
  )
}
