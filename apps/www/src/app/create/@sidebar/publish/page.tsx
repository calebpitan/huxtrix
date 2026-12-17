import { DraftScope } from '@/compositions/editor'

import { PublishAside } from '../../publish/aside'

export default function PublishSidebarPage() {
  return (
    <DraftScope draftId={null}>
      <PublishAside />
    </DraftScope>
  )
}
