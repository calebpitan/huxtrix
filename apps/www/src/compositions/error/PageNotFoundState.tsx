import { Search } from 'lucide-react'
import Link from 'next/link'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { VanishingHat } from '@/components/illustrations/VanishingHat'
import { Button } from '@/components/ui/button'

import { ErrorShortcuts } from './ErrorShortcuts'
import { ErrorState } from './ErrorState'
import { GoBackButton } from './GoBackButton'

/** "Poof! This page vanished": the 404 for a page, as opposed to a profile. */
export function PageNotFoundState() {
  return (
    <ErrorState
      illustration={<VanishingHat />}
      eyebrow="Error 404 · Page not found"
      title="Poof! This page vanished"
      description="We checked everywhere, even up our sleeve. The link may be broken, or the post was moved or deleted."
      actions={
        <>
          <Button asChild size="lg" className="rounded-full">
            <Link href="/">
              <HomeIcon size={18} className="size-[18px]" />
              Take me home
            </Link>
          </Button>

          <GoBackButton className="hidden sm:inline-flex" />

          <Button asChild variant="outline" size="lg" className="rounded-full sm:hidden">
            <Link href="/search">
              <Search className="size-[18px]" aria-hidden="true" />
              Search Huxtrix
            </Link>
          </Button>
        </>
      }
    >
      <ErrorShortcuts />
    </ErrorState>
  )
}
