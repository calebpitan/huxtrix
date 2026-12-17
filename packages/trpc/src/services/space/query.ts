import { Effect } from 'effect'

import { SpaceReadEntityMapper } from '../../entities/space'
import { SpaceRepositoryDep } from '../injection'

/** The most spaces `space.list` returns. */
export const SPACE_LIST_LIMIT = 100

/** Every space that is not deleted, in id order, which is the order the chooser shows. */
export function listSpaces() {
  return Effect.gen(function* () {
    const spaces = yield* SpaceRepositoryDep
    const rows = yield* Effect.promise(() => spaces.listAll({ limit: SPACE_LIST_LIMIT }))
    return rows.map(SpaceReadEntityMapper.fromAggregate)
  })
}
