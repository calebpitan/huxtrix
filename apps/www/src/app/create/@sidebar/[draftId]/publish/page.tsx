import { DraftRouteScope } from '../../../DraftRouteScope'
import { enterDraftRoute, loadedOf } from '../../../draft-route'
import { PublishAside } from '../../../publish/aside'

export interface CreateDraftPublishSidebarPageProps {
  params: Promise<{ draftId: string }>
}

export default async function CreateDraftPublishSidebarPage({
  params,
}: CreateDraftPublishSidebarPageProps) {
  const { draftId } = await params
  const route = await enterDraftRoute(draftId, 'publish')

  return (
    <DraftRouteScope draftId={draftId} loaded={loadedOf(route)}>
      <PublishAside />
    </DraftRouteScope>
  )
}
