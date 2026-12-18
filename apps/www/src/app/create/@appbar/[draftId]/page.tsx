import { DraftAppBarSlot } from '../../DraftAppBarSlot'

export interface CreateDraftAppBarPageProps {
  params: Promise<{ draftId: string }>
}

export default async function CreateDraftAppBarPage({ params }: CreateDraftAppBarPageProps) {
  const { draftId } = await params
  return <DraftAppBarSlot draftId={draftId} step="edit" />
}
