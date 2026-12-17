import { BODY_FORMAT } from '@hux/content'
import {
  DRAFT_LIST_LIMIT,
  type DraftChanges,
  type DraftEntity,
  type DraftSaveInput,
  type DraftSaveOutcome,
  constraintViolation,
} from '@hux/datasource'

import { Effect } from 'effect'

import { type DraftReadEntity, DraftReadEntityMapper } from '../../entities/draft'
import {
  DraftBodyInvalidError,
  DraftBodyTooDeepError,
  DraftImageNotUsableError,
  DraftLimitReachedError,
  DraftNotFoundError,
  DraftPublishedError,
  DraftSpaceNotFoundError,
  DraftTooLargeError,
} from '../../server/errors/draft'
import { AssetRepositoryDep, DraftRepositoryDep, PostRepositoryDep } from '../../services/injection'
import type { SaveDraftInput } from './input'
import { cleanBody } from './sanitize'

export type SaveDraftResult =
  | { status: 'saved'; id: string; revision: number; savedAt: Date }
  | { status: 'conflict'; draft: DraftReadEntity }

function saved(draft: DraftEntity): SaveDraftResult {
  return { status: 'saved', id: draft.id, revision: draft.revision, savedAt: draft.updatedAt }
}

/** The changes to write: only the keys the save carries, the body cleaned, the format the server's. */
function changesOf(input: SaveDraftInput['changes']) {
  return Effect.gen(function* () {
    const changes: DraftChanges = {}
    if (input.type !== undefined) changes.type = input.type
    if (input.title !== undefined) changes.title = input.title
    if (input.subtitle !== undefined) changes.subtitle = input.subtitle
    if (input.spaceId !== undefined) changes.spaceId = input.spaceId
    if (input.coverAssetId !== undefined) changes.coverAssetId = input.coverAssetId
    if (input.media !== undefined) changes.media = input.media
    if (input.tags !== undefined) changes.tags = input.tags
    if (input.visibility !== undefined) changes.visibility = input.visibility
    if (input.rewardsEnabled !== undefined) changes.rewardsEnabled = input.rewardsEnabled

    if (input.body !== undefined) {
      const cleaned = cleanBody(input.body)
      if (!cleaned.ok) {
        if (cleaned.refusal === 'too-deep') return yield* Effect.fail(new DraftBodyTooDeepError())
        if (cleaned.refusal === 'too-large') return yield* Effect.fail(new DraftTooLargeError())
        return yield* Effect.fail(new DraftBodyInvalidError())
      }
      changes.body = cleaned.body
      changes.bodyFormat = BODY_FORMAT
    }

    return changes
  })
}

/** Every asset id the save writes, once each: the cover, then the gallery. */
function assetIdsOf(changes: DraftChanges): string[] {
  const ids = [...(changes.coverAssetId ? [changes.coverAssetId] : []), ...(changes.media ?? [])]
  return [...new Set(ids)]
}

type WriteRefusal = DraftSpaceNotFoundError | DraftImageNotUsableError

/**
 * The repository's save, with a refused write turned into the error that names it: an unknown
 * space or cover is the author's to fix. Only the SQLSTATE and the constraint name are read from
 * the driver's error, and the tagged error holds nothing of it. Any other failure is a defect.
 */
function write(input: DraftSaveInput) {
  return Effect.gen(function* () {
    const drafts = yield* DraftRepositoryDep
    return yield* Effect.tryPromise({
      try: () => drafts.save(input),
      catch: (error) => error,
    }).pipe(
      Effect.catch((error): Effect.Effect<DraftSaveOutcome, WriteRefusal> => {
        const violation = constraintViolation(error)
        if (violation?.constraint === 'fk_drafts_space_id_spaces') {
          return Effect.fail(new DraftSpaceNotFoundError())
        }
        if (violation?.constraint === 'fk_drafts_cover_asset_id_assets') {
          return Effect.fail(new DraftImageNotUsableError())
        }
        return Effect.die(error)
      }),
    )
  })
}

/**
 * Saves the author's draft: creates it on a first save (base revision 0) and patches it after.
 * Runs inside the mutation's transaction; any failure rolls the whole save back.
 *
 * 1. The body is cleaned and measured, before any query.
 * 2. A first save carrying an image is refused without a query: an image can only be uploaded to a
 *    draft that already has a row.
 * 3. A first save by an author at {@link DRAFT_LIST_LIMIT} drafts is refused when the id is free.
 *    A taken id (theirs, their published draft's, or someone else's) goes on to the write, which
 *    answers it as it does below the cap.
 * 4. One conditional write (`DraftRepository.save`).
 * 5. Only when it applied and the save writes images: the images are checked and locked
 *    (`AssetRepository.lockUsableForDraft`). The draft row is locked first and its assets after,
 *    the order publish takes them in, so the two never deadlock. An image publish would not attach
 *    fails the save, and the write is rolled back.
 */
export function saveDraftUseCase(authorId: string, input: SaveDraftInput) {
  return Effect.gen(function* () {
    const changes = yield* changesOf(input.changes)
    const assetIds = assetIdsOf(changes)
    const drafts = yield* DraftRepositoryDep

    if (input.baseRevision === 0) {
      if (assetIds.length > 0) return yield* Effect.fail(new DraftImageNotUsableError())

      const count = yield* Effect.promise(() => drafts.countByAuthor(authorId))
      if (count >= DRAFT_LIST_LIMIT) {
        // The limit answers only a save that would create a row. A taken id goes on to the
        // write, which answers it as it does below the cap: the author's draft, their published
        // draft, or someone else's.
        const taken = yield* Effect.promise(() => drafts.isIdInUse(input.id))
        if (!taken) return yield* Effect.fail(new DraftLimitReachedError())
      }
    }

    const outcome = yield* write({
      id: input.id,
      authorId,
      baseRevision: input.baseRevision,
      saveId: input.saveId,
      changes,
    })

    switch (outcome.kind) {
      case 'applied': {
        if (assetIds.length > 0) {
          const assets = yield* AssetRepositoryDep
          const usable = yield* Effect.promise(() =>
            assets.lockUsableForDraft(assetIds, authorId, input.id),
          )
          if (usable.length !== assetIds.length) {
            return yield* Effect.fail(new DraftImageNotUsableError())
          }
        }
        return saved(outcome.draft)
      }
      case 'repeated':
        return saved(outcome.draft)
      case 'stale':
        return {
          status: 'conflict',
          draft: DraftReadEntityMapper.fromEntity(outcome.draft),
        } satisfies SaveDraftResult
      case 'not-found': {
        const posts = yield* PostRepositoryDep
        const post = yield* Effect.promise(() => posts.findByDraftId(authorId, input.id))
        return yield* Effect.fail(post ? new DraftPublishedError() : new DraftNotFoundError())
      }
    }
  })
}
