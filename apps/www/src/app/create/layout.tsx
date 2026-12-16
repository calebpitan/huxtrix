import { unauthorized } from 'next/navigation'

import { TextEditorProvider } from '@/compositions/editor'
import { PageLayout } from '@/compositions/layout'
import { auth } from '@/lib/auth/server'

import { CreateNavigationGuard } from './navigation-guard'
import { CreatePlateController } from './plate-controller'
import { PublishRequestProvider } from './publish/request'

export interface CreateLayoutProps {
  children: React.ReactNode
  sidebar: React.ReactNode
  appbar: React.ReactNode
}

export default async function CreateLayout({ children, sidebar, appbar }: CreateLayoutProps) {
  // Keeps signed-out visitors out of an editor that cannot save. Not the security boundary: every
  // draft procedure checks the session itself, and this layout does not run again on navigation
  // between the routes under it.
  const session = await auth()
  if (!session) unauthorized()

  return (
    <TextEditorProvider>
      <CreatePlateController>
        <PublishRequestProvider>
          <CreateNavigationGuard />
          <PageLayout
            className="h-[calc(100dvh_-_var(--topbar-height))] xl:h-auto"
            contextClassName="[&>:first-child]:w-100"
          >
            <div className="-mx-4 mt-0 h-full sm:-mx-8 lg:-mx-0 lg:w-full">
              {appbar}
              {children}
            </div>

            <>{sidebar}</>
          </PageLayout>
        </PublishRequestProvider>
      </CreatePlateController>
    </TextEditorProvider>
  )
}
