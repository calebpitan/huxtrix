'use client'

import { Fragment } from 'react'

import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { AppBarPortal, TopBarContent } from '@/compositions/appbar'

import { useDraftsBack } from './use-drafts-back'

/**
 * The drafts page's app bar, below `lg`: Back, the page's name, and New draft. Nothing in it reads
 * a draft: no draft is open on this page. From `lg` the page shows the same two controls beside
 * its heading (see `DraftsList`). Back's rule is `useDraftsBack`.
 */
export function DraftsAppBar() {
  const handleBack = useDraftsBack()

  return (
    <Fragment>
      <AppBarPortal slots="topbar">
        <TopBarContent size="sm" name="Drafts" className="flex items-center justify-between pe-4">
          <Button className="text-base" variant="link" onClick={handleBack}>
            Back
          </Button>
          <span className="font-bold tracking-tight">Drafts</span>
          <Button asChild className="text-base" variant="link">
            <Link href="/create">New draft</Link>
          </Button>
        </TopBarContent>
      </AppBarPortal>

      <AppBarPortal slots={['bottombar', 'bottombar-lg']}>{null}</AppBarPortal>
    </Fragment>
  )
}
