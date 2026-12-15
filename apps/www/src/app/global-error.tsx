'use client'

// Error boundaries must be Client Components
import { useEffect, useTransition } from 'react'

import { RotateCw } from 'lucide-react'
import { DM_Sans } from 'next/font/google'

import { ClosedCurtain } from '@/components/illustrations/ClosedCurtain'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/compositions/error/ErrorState'
import { StandaloneErrorLayout } from '@/compositions/error/StandaloneErrorLayout'
import { ThemeProvider } from '@/compositions/providers/ThemeProvider'
import { getErrorDigest } from '@/lib/errors'
import { cn } from '@/lib/utils'

import './globals.css'

const dmSans = DM_Sans({ variable: '--font-dm-sans', subsets: ['latin'] })

interface GlobalErrorPageProps {
  error: unknown
  retry: () => void
}

/**
 * The fatal error page: the root layout itself failed, so this replaces it with its own document,
 * styles, font and theme, and none of the app's shell or providers.
 */
export default function GlobalErrorPage({ error, retry }: GlobalErrorPageProps) {
  const digest = getErrorDigest(error)
  const [isReloading, startReloading] = useTransition()

  useEffect(() => {
    // Log the error to an error reporting service
    console.error(error)
  }, [error])

  const handleReload = () => {
    startReloading(() => retry())
  }

  return (
    // global-error must include html and body tags
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          'min-h-svh w-full max-w-full',
          'bg-background text-foreground font-sans antialiased',
          dmSans.variable,
        )}
      >
        <title>Huxtrix couldn&apos;t load</title>

        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <StandaloneErrorLayout>
            <ErrorState
              illustration={<ClosedCurtain />}
              title="Huxtrix couldn't load"
              description="Something went wrong before the show could start. Reloading the page usually fixes it."
              actions={
                <>
                  <Button type="button" size="lg" className="rounded-full" onClick={handleReload}>
                    <RotateCw className="size-[18px]" aria-hidden="true" />
                    <span aria-live="polite">{isReloading ? 'Reloading…' : 'Reload page'}</span>
                  </Button>
                  <Button asChild variant="outline" size="lg" className="rounded-full">
                    {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the router may be broken: reload the app instead */}
                    <a href="/">Go to homepage</a>
                  </Button>
                </>
              }
            >
              {digest ? (
                <p className="text-muted-foreground text-[13px]">
                  If this keeps happening, contact us with code {digest}
                </p>
              ) : null}
            </ErrorState>
          </StandaloneErrorLayout>
        </ThemeProvider>
      </body>
    </html>
  )
}
