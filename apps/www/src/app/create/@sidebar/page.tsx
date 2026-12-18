import { DraftScope } from '@/compositions/editor'

import { CreatorSidebar } from '../CreatorSidebar'

export default function CreateSidebarPage() {
  return (
    <DraftScope draftId={null}>
      <CreatorSidebar />
    </DraftScope>
  )
}
