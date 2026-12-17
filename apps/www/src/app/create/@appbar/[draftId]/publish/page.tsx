import { DraftAppBarSlot } from '../../../DraftAppBarSlot'

export interface CreateDraftPublishAppBarPageProps {
  params: Promise<{ draftId: string }>
}

// Without this page, a hard load of /create/<id>/publish would fall back to the slot's default,
// which is the app bar of the new draft.
export default async function CreateDraftPublishAppBarPage({
  params,
}: CreateDraftPublishAppBarPageProps) {
  const { draftId } = await params
  return <DraftAppBarSlot draftId={draftId} step="publish" />
}
