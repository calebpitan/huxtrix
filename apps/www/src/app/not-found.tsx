import { Metadata } from 'next'

import { ErrorPageLayout, PageNotFoundState } from '@/compositions/error'

export const metadata: Metadata = {
  title: 'Page not found — Huxtrix',
}

export default function NotFound() {
  return (
    <ErrorPageLayout>
      <PageNotFoundState />
    </ErrorPageLayout>
  )
}
