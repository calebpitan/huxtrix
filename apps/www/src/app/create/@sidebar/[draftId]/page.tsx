import { CreatorSidebar } from '../../CreatorSidebar'
import { DraftRouteScope } from '../../DraftRouteScope'
import { enterDraftRoute, loadedOf } from '../../draft-route'

export interface CreateDraftSidebarPageProps {
  params: Promise<{ draftId: string }>
}

export default async function CreateDraftSidebarPage({ params }: CreateDraftSidebarPageProps) {
  const { draftId } = await params
  const route = await enterDraftRoute(draftId, 'edit')

  return (
    <DraftRouteScope draftId={draftId} loaded={loadedOf(route)}>
      <CreatorSidebar />
    </DraftRouteScope>
  )
}
