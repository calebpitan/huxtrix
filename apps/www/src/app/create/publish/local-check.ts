import {
  BODY_FORMAT,
  MEDIA_LIMIT,
  POST_IMAGE_LIMIT,
  TAG_LIMIT,
  checkPublishableBody,
  isBlank,
  normalizeTag,
} from '@hux/content'
import type { PublishField, PublishProblem } from '@hux/trpc'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import type { SpaceChoice, SpacesState } from '@/compositions/editor/chosen-space'
import { draftBodyNodes } from '@/compositions/editor/draft-body'
import { DRAFT_SAVE_BODY_LIMITS, toSavedBody } from '@/compositions/editor/saved-body'
import {
  afterUploadsSettle,
  savedBodyNodes,
  savedCoverOf,
  savedMediaOf,
} from '@/compositions/editor/saved-images'
import type { SessionImages } from '@/lib/uploads/images'

export interface LocalCheckContext {
  /** The space list as this tab has it: a space it does not hold is refused only once it loaded */
  spaces: readonly SpaceChoice[]
  spacesState: SpacesState
  /**
   * The draft session's images: an upload counts while it can still be saved (on its way or
   * ready), and not once it failed or was canceled. Without them only stored images count.
   */
  images?: Pick<SessionImages, 'resolve' | 'savedRef'> | null
}

/**
 * What publish would refuse in the draft as this tab holds it, found with the server's own check
 * (`@hux/content`) before anything is saved or sent: in the server's order, field by field. Empty
 * means "ask the server", which still decides the author, the space, the images and the revision.
 * It counts the images the last save will carry once the uploads settle (`afterUploadsSettle`): a
 * stored asset, or an upload that has not failed or been canceled. Whether one fails is answered
 * after this check, by the uploads (`publish-uploads.ts`), and the server checks each.
 */
export function localPublishProblems(draft: Draft, context: LocalCheckContext): PublishProblem[] {
  const article = draft.type === 'article'
  const settled = afterUploadsSettle(context.images ?? null)
  const problems: PublishProblem[] = []
  const add = (
    field: PublishField,
    reason: PublishProblem['reason'],
    block?: PublishProblem['block'],
  ) => {
    const key = `${field} ${reason} ${block ?? ''}`
    if (
      problems.some(
        (problem) => `${problem.field} ${problem.reason} ${problem.block ?? ''}` === key,
      )
    ) {
      return
    }
    problems.push(block ? { field, reason, block } : { field, reason })
  }

  if (article && isBlank(draft.title)) add('title', 'title-missing')

  if (article && draft.spaceId === null) add('space', 'space-missing')
  if (
    draft.spaceId !== null &&
    context.spacesState === 'ready' &&
    !context.spaces.some((space) => space.id === draft.spaceId)
  ) {
    add('space', 'space-not-found')
  }

  const tags = new Set(draft.tags.map(normalizeTag).filter((tag) => tag !== ''))
  if (article && tags.size > TAG_LIMIT) add('tags', 'tags-too-many')

  const gallery = savedMediaOf(draft.media, settled)
  const media = article ? [] : gallery
  if (article && gallery.length > 0) add('media', 'article-has-gallery')
  if (!article && media.length > MEDIA_LIMIT) add('media', 'media-too-many')

  // The body as the last save sends it once the uploads settle (a node with only an address left
  // out), which is what the server checks.
  const nodes = savedBodyNodes(draftBodyNodes(draft.body), settled)
  const saved = nodes ? toSavedBody(nodes, DRAFT_SAVE_BODY_LIMITS) : null
  let imageCount = 0
  if (saved === null) add('body', 'body-unreadable')
  else if (saved.kind === 'too-deep') add('body', 'body-too-deep')
  else if (saved.kind === 'too-large') add('body', 'body-too-long')
  else {
    const check = checkPublishableBody(saved.value, BODY_FORMAT, {
      kind: article ? 'article' : 'post',
      hasMedia: media.length > 0,
    })
    for (const problem of check.problems) add('body', problem.reason, problem.block)
    imageCount = check.imageIds.length
  }

  const cover = article && savedCoverOf(draft.cover, settled) !== null ? 1 : 0
  if (cover + media.length + imageCount > POST_IMAGE_LIMIT) {
    add('body', 'body-too-many-images')
  }

  return problems
}
