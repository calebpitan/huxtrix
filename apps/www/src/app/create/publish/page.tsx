import { DraftRouteScope } from '../DraftRouteScope'
import { publishMetadata } from '../draft-route'
import { signedInMetadata } from '../sign-in'
import { PublishStep } from './step'

export function generateMetadata() {
  return signedInMetadata(publishMetadata)
}

export default function CreatePublishPage() {
  return (
    <DraftRouteScope draftId={null} page>
      <PublishStep />
    </DraftRouteScope>
  )
}
