import { Fragment, ReactNode } from 'react'

import { PageAppBar, PageLayout } from '@/compositions/layout'

import { ErrorPanel } from './ErrorPanel'

interface ErrorPageLayoutProps {
  children: ReactNode
}

/**
 * The app shell for an in-app error route (not-found, forbidden, unauthorized): the sidebar, the
 * mobile top and bottom bars, and the error panel around `children`. The right context column is
 * empty and hidden, so the panel takes the whole main area.
 */
export function ErrorPageLayout({ children }: ErrorPageLayoutProps) {
  return (
    <PageLayout contextClassName="xl:hidden">
      <Fragment>
        <PageAppBar />
        <ErrorPanel>{children}</ErrorPanel>
      </Fragment>

      <Fragment />
    </PageLayout>
  )
}
