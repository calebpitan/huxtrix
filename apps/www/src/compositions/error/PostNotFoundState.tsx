import { UserRound } from 'lucide-react'
import Link from 'next/link'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { VanishingHat } from '@/components/illustrations/VanishingHat'
import { Button } from '@/components/ui/button'

import { ErrorState } from './ErrorState'

export interface PostNotFoundStateProps {
  /** The author's username, decoded, whose profile the page offers instead */
  username: string
}

/** "This post isn't here": the 404 for a post whose author exists. */
export function PostNotFoundState({ username }: PostNotFoundStateProps) {
  return (
    <ErrorState
      illustration={<VanishingHat />}
      eyebrow="Error 404 · Post not found"
      title="This post isn't here"
      description="It may have been unpublished, or the link may be mistyped."
      actions={
        <>
          <Button asChild size="lg" className="rounded-full">
            <Link href={`/${encodeURIComponent(username)}`}>
              <UserRound className="size-[18px]" aria-hidden="true" />
              <span className="max-w-[20ch] truncate">See @{username}&rsquo;s profile</span>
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
