'use client'

import { Fragment } from 'react'

import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { AppBarPortal, TopBarContent } from '@/compositions/appbar'

import { draftsReturnPath } from '../drafts-return'

/**
 * The drafts page's app bar: Back, and the page's name. Nothing in it reads a draft: no draft is
 * open on this page.
 *
 * Back goes where the author came from inside the create pages, never to a new draft behind their
 * back: `router.back()` when a link to this page remembered an address (see `drafts-return.ts`);
 * `/create` only when there is none, because the page was loaded or typed in.
 */
export function DraftsAppBar() {
  const router = useRouter()

  const handleBack = () => {
    if (draftsReturnPath() === null) router.push('/create')
    else router.back()
  }

  return (
    <Fragment>
      <AppBarPortal slots="topbar">
        <TopBarContent size="sm" name="Drafts" className="flex items-center justify-between pe-4">
          <Button className="text-base" variant="link" onClick={handleBack}>
            Back
          </Button>
          <span className="font-bold tracking-tight">Drafts</span>
          {/* Balances Back, so the name sits in the middle. */}
          <span aria-hidden className="w-16" />
        </TopBarContent>
      </AppBarPortal>

      <AppBarPortal slots={['bottombar', 'bottombar-lg']}>{null}</AppBarPortal>
    </Fragment>
  )
}
