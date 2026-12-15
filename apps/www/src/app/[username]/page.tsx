import { Metadata } from 'next'
import { notFound } from 'next/navigation'

import * as AnimatedProfile from '@/compositions/profile/Animated'
import { latestHacks } from '@/compositions/data/latest-hacks'
import { PageAppBar, PageLayout } from '@/compositions/layout'
import { AnimatedProfileProvider } from '@/compositions/profile/AnimatedProvider'
import { LatestHacksSection } from '@/compositions/section/LatestHacks'
import { getUserByUsername } from '@/lib/datasource/user'
import { isReservedPath } from '@/lib/reserved-paths'

interface Params {
  username: string
}

export interface ProfilePageProps {
  params: Promise<Params>
}

export async function generateMetadata({
  params: paramsPromise,
}: ProfilePageProps): Promise<Metadata> {
  const params = await paramsPromise
  const profile = await getUserByUsername(params.username)

  if (!profile) {
    // not-found.tsx renders the page 404 for the app's own paths, so the title says the same.
    return {
      title: isReservedPath(params.username)
        ? 'Page not found — Huxtrix'
        : 'Profile not found — Huxtrix',
    }
  }

  return {
    title: `${profile.names.name} — Huxtrix`,
    description: profile.summary,
  }
}

export default async function ProfilePage({ params: paramsPromise }: ProfilePageProps) {
  const params = await paramsPromise
  const user = await getUserByUsername(params.username)

  // Called before anything renders, so the response status is 404.
  if (!user) notFound()

  const profile = {
    name: user.names.name,
    avatar: user.avatar,
    socials: user.socials,
    summary: user.summary,
    username: user.username ?? '',
  }

  return (
    <AnimatedProfileProvider profile={profile}>
      <PageAppBar />
      <PageLayout>
        <AnimatedProfile.Root>
          <AnimatedProfile.Anchor>
            <LatestHacksSection latestHacks={latestHacks} />
          </AnimatedProfile.Anchor>
        </AnimatedProfile.Root>

        <AnimatedProfile.Sidebar />
      </PageLayout>
    </AnimatedProfileProvider>
  )
}
