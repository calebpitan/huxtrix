'use client'

import { Fragment } from 'react'

import { LogIn } from 'lucide-react'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { useCallbackPath } from '@/hooks/use-callback-path'
import { Links } from '@/lib/links'

/**
 * Sign in and Create account, each bringing the person back to the page they are on.
 */
export function SignInActions() {
  const callbackPath = useCallbackPath()

  return (
    <Fragment>
      <Button asChild size="lg" className="rounded-full">
        <Link href={Links.signin(callbackPath)}>
          <LogIn className="size-[18px]" aria-hidden="true" />
          Sign in
        </Link>
      </Button>
      <Button asChild variant="outline" size="lg" className="rounded-full">
        <Link href={Links.signup(callbackPath)}>Create account</Link>
      </Button>
    </Fragment>
  )
}
