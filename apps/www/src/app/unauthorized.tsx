import { Metadata } from 'next'

import { AdmitOneTicket } from '@/components/illustrations/AdmitOneTicket'
import { ErrorPageLayout, ErrorState, SignInActions } from '@/compositions/error'

export const metadata: Metadata = {
  title: 'Sign in needed — Huxtrix',
}

export default function Unauthorized() {
  return (
    <ErrorPageLayout>
      <ErrorState
        illustration={<AdmitOneTicket />}
        eyebrow="Error 401 · Sign in needed"
        title="Got your ticket?"
        description="Sign in to see this page. New to Huxtrix? Create an account and we'll bring you right back here."
        actions={<SignInActions />}
      />
    </ErrorPageLayout>
  )
}
