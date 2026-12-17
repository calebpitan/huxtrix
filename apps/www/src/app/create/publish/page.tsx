import { DraftScope } from '@/compositions/editor'

import { signedInMetadata } from '../sign-in'
import { PublishStep } from './step'

export function generateMetadata() {
  return signedInMetadata({
    title: 'Publish — Huxtrix',
    description: 'Choose where your article appears',
  })
}

export default function CreatePublishPage() {
  return (
    <DraftScope draftId={null} page>
      <PublishStep />
    </DraftScope>
  )
}
