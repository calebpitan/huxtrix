import { DraftRouteScope } from '../../DraftRouteScope'
import { PublishAside } from '../../publish/aside'

export default function PublishSidebarPage() {
  return (
    <DraftRouteScope draftId={null}>
      <PublishAside />
    </DraftRouteScope>
  )
}
