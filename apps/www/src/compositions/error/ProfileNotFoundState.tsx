import { Search } from 'lucide-react'
import Link from 'next/link'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { EmptySpotlight } from '@/components/illustrations/EmptySpotlight'
import { Button } from '@/components/ui/button'

import { ErrorState } from './ErrorState'

export interface ProfileNotFoundStateProps {
  /** The username looked up, decoded; a leading `@` is dropped. Empty for the generic title. */
  username: string
}

/** "Nobody here goes by @name": the 404 for a profile, and for a post whose author is not found. */
export function ProfileNotFoundState({ username: requested }: ProfileNotFoundStateProps) {
  const username = requested.replace(/^@/, '')

  return (
    <ErrorState
      illustration={<EmptySpotlight />}
      eyebrow="Error 404 · Profile not found"
      title={
        username ? (
          <>
            Nobody here goes by{' '}
            <span className="text-brand [overflow-wrap:anywhere]">@{username}</span>
          </>
        ) : (
          'Nobody here goes by that name'
        )
      }
      description="Check the spelling, or look them up by name. They may have changed their username or closed their account."
      actions={
        <>
          <Button asChild size="lg" className="rounded-full">
            <Link href="/search">
              <Search className="size-[18px]" aria-hidden="true" />
              Find people
            </Link>
          </Button>

          <Button asChild variant="outline" size="lg" className="rounded-full">
            <Link href="/">
              <HomeIcon size={18} className="size-[18px]" />
              Take me home
            </Link>
          </Button>
        </>
      }
    />
  )
}
