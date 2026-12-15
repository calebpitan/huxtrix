import { Search } from 'lucide-react'
import { headers } from 'next/headers'
import Link from 'next/link'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { EmptySpotlight } from '@/components/illustrations/EmptySpotlight'
import { Button } from '@/components/ui/button'
import { ErrorPageLayout, ErrorState, PageNotFoundState } from '@/compositions/error'
import { isReservedPath } from '@/lib/reserved-paths'

/**
 * The username a not-found profile was looked up by. A not-found file gets no params, so it is
 * read from the first segment of the `x-pathname` header that `proxy.ts` sets.
 */
async function readFirstSegment() {
  const pathname = (await headers()).get('x-pathname') ?? ''
  const segment = pathname.split('/')[1] ?? ''

  try {
    return decodeURIComponent(segment)
  } catch {
    // A malformed escape: fall back to the generic title.
    return ''
  }
}

export default async function ProfileNotFound() {
  const segment = await readFirstSegment()

  // `[username]` also catches the app's own paths, such as `/search` before it has a page.
  if (isReservedPath(segment)) {
    return (
      <ErrorPageLayout>
        <PageNotFoundState />
      </ErrorPageLayout>
    )
  }

  const username = segment.replace(/^@/, '')

  return (
    <ErrorPageLayout>
      <ErrorState
        illustration={<EmptySpotlight />}
        eyebrow="Error 404 · Profile not found"
        title={
          username ? (
            <>
              Nobody here goes by{' '}
              <span className="text-brand [overflow-wrap:anywhere]">@{username}</span>
            </>
          ) : (
            'Nobody here goes by that name'
          )
        }
        description="Check the spelling, or look them up by name. They may have changed their username or closed their account."
        actions={
          <>
            <Button asChild size="lg" className="rounded-full">
              <Link href="/search">
                <Search className="size-[18px]" aria-hidden="true" />
                Find people
              </Link>
            </Button>

            <Button asChild variant="outline" size="lg" className="rounded-full">
              <Link href="/">
                <HomeIcon size={18} className="size-[18px]" />
                Take me home
              </Link>
            </Button>
          </>
        }
      />
    </ErrorPageLayout>
  )
}
