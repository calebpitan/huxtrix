import { Fragment } from 'react'

import { LogIn } from 'lucide-react'
import { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'

import { AdmitOneTicket } from '@/components/illustrations/AdmitOneTicket'
import { Button } from '@/components/ui/button'
import { ErrorPageLayout, ErrorState } from '@/compositions/error'
import { Links } from '@/lib/links'
import { getServerUrl } from '@/lib/server'

export const metadata: Metadata = {
  title: 'Sign in needed — Huxtrix',
}

export default async function Unauthorized() {
  const url = getServerUrl(await headers(), (v) => new URL(v))
  const callbackUrl = url ? url.pathname + url.search : undefined

  return (
    <ErrorPageLayout>
      <ErrorState
        illustration={<AdmitOneTicket />}
        eyebrow="Error 401 · Sign in needed"
        title="Got your ticket?"
        description="Sign in to see this page. New to Huxtrix? Create an account and we'll bring you right back here."
        actions={
          <Fragment>
            <Button asChild size="lg" className="rounded-full">
              <Link href={Links.signin(callbackUrl)}>
                <LogIn className="size-[18px]" aria-hidden="true" />
                Sign in
              </Link>
            </Button>
            {/* The signup page reads no callback yet, so there is none to pass. */}
            <Button asChild variant="outline" size="lg" className="rounded-full">
              <Link href={Links.signup(callbackUrl)}>Create account</Link>
            </Button>
          </Fragment>
        }
      />
    </ErrorPageLayout>
  )
}
