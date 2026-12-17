import { DraftScope } from '@/compositions/editor'

import { CreatorMain } from './main'
import { signedInMetadata } from './sign-in'

export function generateMetadata() {
  return signedInMetadata({
    title: 'Create — Huxtrix',
    description: 'Get creative: share a useful hack or trick',
  })
}

export default function CreatorPage() {
  return (
    <DraftScope draftId={null} page>
      <CreatorMain />
    </DraftScope>
  )
}
