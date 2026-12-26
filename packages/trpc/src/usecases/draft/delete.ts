import { ID } from '@hux/datasource'

import { Effect } from 'effect'
import z from 'zod'

import { DraftNotFoundError } from '../../server/errors/draft/not-found'
import { DraftRepositoryDep } from '../../services/injection'

export const deleteDraftInput = z.strictObject({ id: ID })

/**
 * Deletes the author's draft, for real: its id is free again afterwards. `DraftNotFoundError` when
 * the author has no draft with the id, which a client reads as done: either way the draft is not
 * theirs now. The draft's images keep their rows, with `draft_id` set null by the foreign key.
 */
export function deleteDraftUseCase(authorId: string, input: z.output<typeof deleteDraftInput>) {
  return Effect.gen(function* () {
    const drafts = yield* DraftRepositoryDep
    const deleted = yield* Effect.promise(() => drafts.deleteOwned(input.id, authorId))
    if (!deleted) return yield* Effect.fail(new DraftNotFoundError())
  })
}
