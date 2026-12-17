import { DraftScope } from '@/compositions/editor'

import { CreatorAppBar } from '../CreatorAppBar'

export default function CreateAppBarPage() {
  return (
    <DraftScope draftId={null}>
      <CreatorAppBar />
    </DraftScope>
  )
}
