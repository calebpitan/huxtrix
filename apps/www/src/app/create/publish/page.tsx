import { DraftScope } from '@/compositions/editor'

import { publishMetadata } from '../draft-route'
import { signedInMetadata } from '../sign-in'
import { PublishStep } from './step'

export function generateMetadata() {
  return signedInMetadata(publishMetadata)
}

export default function CreatePublishPage() {
  return (
    <DraftScope draftId={null} page>
      <PublishStep />
    </DraftScope>
  )
}
