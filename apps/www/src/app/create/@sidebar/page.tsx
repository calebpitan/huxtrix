import { CreatorSidebar } from '../CreatorSidebar'
import { DraftRouteScope } from '../DraftRouteScope'

export default function CreateSidebarPage() {
  return (
    <DraftRouteScope draftId={null}>
      <CreatorSidebar />
    </DraftRouteScope>
  )
}
