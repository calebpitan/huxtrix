'use client'

import { Fragment } from 'react'

import { LogIn } from 'lucide-react'
import Link from 'next/link'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { Button } from '@/components/ui/button'
import { useCallbackPath } from '@/hooks/use-callback-path'
import { Links } from '@/lib/links'

export interface ForbiddenActionsProps {
  /** Whether someone is signed in: they switch account; nobody signed in signs in. */
  signedIn: boolean
}

/** The 403 page's actions: home, and a way in that comes back to this page. */
export function ForbiddenActions({ signedIn }: ForbiddenActionsProps) {
  const callbackPath = useCallbackPath()

  return (
    <Fragment>
      <Button asChild size="lg" className="rounded-full">
        <Link href="/">
          <HomeIcon className="size-[18px]" />
          Take me home
        </Link>
      </Button>
      <Button asChild variant="outline" size="lg" className="rounded-full">
        <Link href={Links.signin(callbackPath)}>
          <LogIn className="size-[18px]" aria-hidden="true" />
          {signedIn ? 'Switch account' : 'Sign in'}
        </Link>
      </Button>
    </Fragment>
  )
}
