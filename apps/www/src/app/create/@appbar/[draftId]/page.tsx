import { CreatorAppBar } from '../../CreatorAppBar'
import { DraftRouteScope } from '../../DraftRouteScope'
import { enterDraftRoute, loadedOf } from '../../draft-route'

export interface CreateDraftAppBarPageProps {
  params: Promise<{ draftId: string }>
}

export default async function CreateDraftAppBarPage({ params }: CreateDraftAppBarPageProps) {
  const { draftId } = await params
  const route = await enterDraftRoute(draftId)

  return (
    <DraftRouteScope draftId={draftId} loaded={loadedOf(route)}>
      <CreatorAppBar />
    </DraftRouteScope>
  )
}
