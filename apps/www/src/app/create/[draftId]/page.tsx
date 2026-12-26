import { DraftRouteScope } from '../DraftRouteScope'
import { createMetadata, draftRouteMetadata, enterDraftRoute, loadedOf } from '../draft-route'
import { CreatorMain } from '../main'

export interface CreateDraftPageProps {
  params: Promise<{ draftId: string }>
}

export async function generateMetadata({ params }: CreateDraftPageProps) {
  return draftRouteMetadata((await params).draftId, createMetadata)
}

/** A stored draft in the editor, or an empty one whose first save creates it at this id. */
export default async function CreateDraftPage({ params }: CreateDraftPageProps) {
  const { draftId } = await params
  const route = await enterDraftRoute(draftId, 'edit')

  return (
    <DraftRouteScope draftId={draftId} loaded={loadedOf(route)} page>
      <CreatorMain />
    </DraftRouteScope>
  )
}
