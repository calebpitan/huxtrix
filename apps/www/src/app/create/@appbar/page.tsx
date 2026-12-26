import { CreatorAppBar } from '../CreatorAppBar'
import { DraftRouteScope } from '../DraftRouteScope'

export default function CreateAppBarPage() {
  return (
    <DraftRouteScope draftId={null}>
      <CreatorAppBar />
    </DraftRouteScope>
  )
}
