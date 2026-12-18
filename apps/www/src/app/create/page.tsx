import { DraftScope } from '@/compositions/editor'

import { createMetadata } from './draft-route'
import { CreatorMain } from './main'
import { signedInMetadata } from './sign-in'

export function generateMetadata() {
  return signedInMetadata(createMetadata)
}

export default function CreatorPage() {
  return (
    <DraftScope draftId={null} page>
      <CreatorMain />
    </DraftScope>
  )
}
