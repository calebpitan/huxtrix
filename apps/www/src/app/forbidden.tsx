import { VelvetRope } from '@/components/illustrations/VelvetRope'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getNavAvatar } from '@/compositions/data/nav-items'
import { ErrorPageLayout, ErrorState } from '@/compositions/error'
import { ForbiddenActions } from '@/compositions/error/ForbiddenActions'
import { forbiddenMetadata } from '@/compositions/error/metadata'
import { getSessionUser } from '@/lib/datasource/user'

export const metadata = forbiddenMetadata

interface SignedInAsProps {
  username: string
  image: string | null
  initials: string
}

/** "Signed in as @username", so a reader can tell they are on the wrong account. */
function SignedInAs({ username, image, initials }: SignedInAsProps) {
  return (
    <p className="bg-muted/60 flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4">
      <Avatar aria-hidden="true">
        {image ? <AvatarImage src={image} alt="" /> : null}
        <AvatarFallback className="text-foreground text-xs font-bold">{initials}</AvatarFallback>
      </Avatar>
      <span className="text-foreground/70 text-sm">
        Signed in as <span className="text-foreground font-semibold">@{username}</span>
      </span>
    </p>
  )
}

export default async function Forbidden() {
  const user = await getSessionUser()
  const avatar = getNavAvatar(user)

  return (
    <ErrorPageLayout>
      <ErrorState
        illustration={<VelvetRope />}
        eyebrow="Error 403 · Private"
        title="This one's backstage"
        description="Only the author, or members of the space it was posted in, can see this. If someone shared it with you, check you're signed in to the right account."
        status={
          user?.username && avatar ? <SignedInAs username={user.username} {...avatar} /> : null
        }
        actions={<ForbiddenActions signedIn={user !== null} />}
      />
    </ErrorPageLayout>
  )
}
