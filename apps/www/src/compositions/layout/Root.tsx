import { TRPCReactProvider } from '@hux/trpc/react'
import { HydrationBoundary, dehydrate } from '@tanstack/react-query'

import { NavigationGuardProvider } from 'next-navigation-guard'

import { SidebarProvider } from '@/components/ui/sidebar'
import { AppBarPassthrough, AppBarProvider, AppBarSlot } from '@/compositions/appbar'
import { ProfileSetup } from '@/compositions/profile'
import { ThemeProvider } from '@/compositions/providers'
import { SessionProvider } from '@/lib/auth/client'
import { getSession } from '@/lib/auth/server'
import { getSessionUser } from '@/lib/datasource/user'
import { getServerTRPC } from '@/lib/trpc/server'
import { evaluate } from '@/lib/utils'

interface RootLayoutProps {
  readonly children: React.ReactNode
  readonly shouldForceUserUpdate?: boolean
}

export async function RootLayout({ children }: RootLayoutProps) {
  const { queryClient } = getServerTRPC()
  const session = await getSession()
  const { shouldForceUserUpdate, user } = await evaluate(async () => {
    // Into the request's query client, which is dehydrated below for the browser's `user.getByID`.
    const user = await getSessionUser()
    if (user) {
      return {
        shouldForceUserUpdate: user.username === null,
        user: {
          id: user.id,
          firstName: user.names.first,
          lastName: user.names.last,
          username: user.username ?? '',
        },
      }
    }

    return { shouldForceUserUpdate: false, user: null }
  })

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <NavigationGuardProvider>
        <SessionProvider session={session}>
          <TRPCReactProvider>
            <HydrationBoundary state={dehydrate(queryClient)}>
              <AppBarProvider>
                <div data-component="root-layout" className="relative flex min-h-dvh flex-col">
                  <AppBarPassthrough slot="topbar">
                    <AppBarSlot slot="topbar" className="flex-1 lg:hidden" />
                  </AppBarPassthrough>

                  <div className="flex w-full flex-1 flex-col">
                    <SidebarProvider className="min-h-[calc(100dvh_-_var(--topbar-height,_var(--appbar-size-base)))] w-full flex-1 lg:min-h-full">
                      {children}

                      {shouldForceUserUpdate && <ProfileSetup user={user!} />}
                    </SidebarProvider>
                  </div>

                  <AppBarPassthrough slot="bottombar">
                    {/* <BreakpointPassthrough breakpoints="lg" strategy="exclude"> */}
                    <AppBarSlot
                      slot="bottombar"
                      data-breakpoint-excluded="lg"
                      breakpoint="lg"
                      strategy="exclude"
                    />
                    {/* </BreakpointPassthrough> */}
                  </AppBarPassthrough>
                </div>
              </AppBarProvider>
            </HydrationBoundary>
          </TRPCReactProvider>
        </SessionProvider>
      </NavigationGuardProvider>
    </ThemeProvider>
  )
}
