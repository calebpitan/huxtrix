import { DraftScope } from '@/compositions/editor'

import { CreatorAppBar } from '../../CreatorAppBar'
import { enterDraftRoute, loadedOf } from '../../draft-route'

export interface CreateDraftAppBarPageProps {
  params: Promise<{ draftId: string }>
}

export default async function CreateDraftAppBarPage({ params }: CreateDraftAppBarPageProps) {
  const { draftId } = await params
  const route = await enterDraftRoute(draftId)

  return (
    <DraftScope draftId={draftId} loaded={loadedOf(route)}>
      <CreatorAppBar />
    </DraftScope>
  )
}
