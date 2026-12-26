import { DraftRouteScope } from './DraftRouteScope'
import { createMetadata } from './draft-route'
import { CreatorMain } from './main'
import { signedInMetadata } from './sign-in'

export function generateMetadata() {
  return signedInMetadata(createMetadata)
}

export default function CreatorPage() {
  return (
    <DraftRouteScope draftId={null} page>
      <CreatorMain />
    </DraftRouteScope>
  )
}
