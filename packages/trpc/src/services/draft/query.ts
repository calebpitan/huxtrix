import { Effect } from 'effect'

import { type DraftGetResult, DraftReadEntityMapper } from '../../entities/draft'
import { DraftNotFoundError } from '../../server/errors/draft/not-found'
import { DraftRepositoryDep, PostRepositoryDep } from '../injection'

/**
 * What the author's id holds, for `draft.get`: their draft, the post they published from it, or
 * nothing at all (`none`). An id that someone else holds fails with `DraftNotFoundError`.
 *
 * Up to three reads, each only when the one before found nothing: the author's draft, the author's
 * post from this id, then whether anyone holds the id.
 */
export function getDraft(authorId: string, id: string) {
  return Effect.gen(function* () {
    const drafts = yield* DraftRepositoryDep
    const draft = yield* Effect.promise(() => drafts.findOwned(id, authorId))
    if (draft) {
      return { status: 'draft', draft: DraftReadEntityMapper.fromEntity(draft) } as const
    }

    const posts = yield* PostRepositoryDep
    const post = yield* Effect.promise(() => posts.findByDraftId(authorId, id))
    if (post) {
      return { status: 'published', post: DraftReadEntityMapper.fromPost(post) } as const
    }

    const taken = yield* Effect.promise(() => drafts.isIdInUse(id))
    if (taken) return yield* Effect.fail(new DraftNotFoundError())

    return { status: 'none' } as const satisfies DraftGetResult
  })
}

/** The author's drafts, most recently edited first, without bodies. */
export function listDrafts(authorId: string) {
  return Effect.gen(function* () {
    const drafts = yield* DraftRepositoryDep
    const rows = yield* Effect.promise(() => drafts.listByAuthor(authorId))
    return rows.map(DraftReadEntityMapper.fromSummary)
  })
}
