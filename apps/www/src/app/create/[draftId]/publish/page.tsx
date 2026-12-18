import { DraftRouteScope } from '../../DraftRouteScope'
import { draftRouteMetadata, enterDraftRoute, loadedOf, publishMetadata } from '../../draft-route'
import { PublishStep } from '../../publish/step'

export interface CreateDraftPublishPageProps {
  params: Promise<{ draftId: string }>
}

export async function generateMetadata({ params }: CreateDraftPublishPageProps) {
  return draftRouteMetadata((await params).draftId, publishMetadata)
}

/** A stored draft's publish step: the same answers as its editor, `/create/<id>`. */
export default async function CreateDraftPublishPage({ params }: CreateDraftPublishPageProps) {
  const { draftId } = await params
  const route = await enterDraftRoute(draftId, 'publish')

  return (
    <DraftRouteScope draftId={draftId} loaded={loadedOf(route)} page>
      <PublishStep />
    </DraftRouteScope>
  )
}
