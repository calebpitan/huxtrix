'use client'

// Error boundaries must be Client Components
import { Fragment, useEffect } from 'react'

import { RotateCw } from 'lucide-react'
import Link from 'next/link'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { BackfiredTrick } from '@/components/illustrations/BackfiredTrick'
import { Button } from '@/components/ui/button'
import { ErrorPanel } from '@/compositions/error/ErrorPanel'
import { ErrorReference } from '@/compositions/error/ErrorReference'
import { ErrorState } from '@/compositions/error/ErrorState'
import { PageLayout } from '@/compositions/layout/Page'
import { PageTopBar } from '@/compositions/layout/PageTopBar'
import { getErrorDigest } from '@/lib/errors'

interface ErrorPageProps {
  error: unknown
  retry: () => void
}

/**
 * The 500 page, inside the app shell. `ErrorPageLayout` cannot be used here: its `PageAppBar` is an
 * async server component, and an error boundary is a client component. So this composes the same
 * layout with the client top bar only.
 */
export default function ErrorPage({ error, retry }: ErrorPageProps) {
  const digest = getErrorDigest(error)

  useEffect(() => {
    // Log the error to an error reporting service
    console.error(error)
  }, [error])

  return (
    <PageLayout contextClassName="xl:hidden">
      <Fragment>
        <PageTopBar />
        <ErrorPanel>
          <ErrorState
            illustration={<BackfiredTrick />}
            eyebrow="Error 500 · Something went wrong"
            title="Oops, that trick backfired"
            description={
              <>
                <span className="sm:hidden">
                  Something went wrong on our side, not yours. Give it another go.
                </span>
                <span className="hidden sm:inline">
                  Something went wrong on our side, not yours. Give it another go; it usually works
                  the second time.
                </span>
              </>
            }
            actions={
              <>
                <Button type="button" size="lg" className="rounded-full" onClick={() => retry()}>
                  <RotateCw className="size-[18px]" aria-hidden="true" />
                  Try again
                </Button>
                <Button asChild variant="outline" size="lg" className="rounded-full">
                  <Link href="/">
                    <HomeIcon className="size-[18px]" />
                    Take me home
                  </Link>
                </Button>
              </>
            }
          >
            {digest ? <ErrorReference code={digest} /> : null}
          </ErrorState>
        </ErrorPanel>
      </Fragment>

      <Fragment />
    </PageLayout>
  )
}
