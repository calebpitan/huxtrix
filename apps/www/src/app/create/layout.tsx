import { HydrationBoundary } from '@tanstack/react-query'

import { TextEditorProvider } from '@/compositions/editor'
import { PageLayout } from '@/compositions/layout'

import { DraftAutosave } from './DraftAutosave'
import { CreateNavigationGuard } from './navigation-guard'
import { CreatePlateController } from './plate-controller'
import { PublishRequestProvider } from './publish/request'
import { requireSignIn } from './sign-in'
import { prefetchSpaces } from './spaces-prefetch'

export interface CreateLayoutProps {
  children: React.ReactNode
  sidebar: React.ReactNode
  appbar: React.ReactNode
}

export default async function CreateLayout({ children, sidebar, appbar }: CreateLayoutProps) {
  // Runs on a full load and when a navigation enters /create, not on navigation between the routes
  // under it.
  await requireSignIn()
  const spaces = await prefetchSpaces()

  return (
    <HydrationBoundary state={spaces}>
      <TextEditorProvider>
        <CreatePlateController>
          <PublishRequestProvider>
            <DraftAutosave />
            <CreateNavigationGuard />
            <PageLayout
              className="h-[calc(100dvh_-_var(--topbar-height))] xl:h-auto"
              contextClassName="[&>:first-child]:w-100"
            >
              {/* Stretched: as a centred flex item it would take its content's width (the toolbar's
                  one row), wider than a narrow screen. The negative margins widen it to the edges. */}
              <div className="-mx-4 mt-0 h-full self-stretch sm:-mx-8 lg:-mx-0 lg:w-full">
                {appbar}
                {children}
              </div>

              <>{sidebar}</>
            </PageLayout>
          </PublishRequestProvider>
        </CreatePlateController>
      </TextEditorProvider>
    </HydrationBoundary>
  )
}
