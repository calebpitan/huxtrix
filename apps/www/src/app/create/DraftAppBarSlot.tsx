import { CreatorAppBar } from './CreatorAppBar'
import { DraftRouteScope } from './DraftRouteScope'
import { enterDraftRoute, loadedOf } from './draft-route'
import type { CreateRoute } from './paths'

export interface DraftAppBarSlotProps {
  draftId: string
  /** The step of the route the slot renders for, so its interrupts match the page's. */
  step: CreateRoute['step']
}

/** The app bar slot of a stored draft's routes, `/create/<id>` and `/create/<id>/publish`. */
export async function DraftAppBarSlot({ draftId, step }: DraftAppBarSlotProps) {
  const route = await enterDraftRoute(draftId, step)

  return (
    <DraftRouteScope draftId={draftId} loaded={loadedOf(route)}>
      <CreatorAppBar />
    </DraftRouteScope>
  )
}
