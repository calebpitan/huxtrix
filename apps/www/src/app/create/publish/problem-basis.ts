import type { PublishField, PublishProblem } from '@hux/trpc'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import { draftBodiesEqual } from '@/compositions/editor/draft-body'

/**
 * The values a refusal was found in: the draft's type, and each checked field's value. A problem
 * is shown only while its field still holds that value (`liveProblems`).
 */
export interface ProblemBasis {
  type: Draft['type']
  title: string
  spaceId: string | null
  tags: readonly string[]
  coverUrl: string | null
  media: readonly string[]
  body: Draft['body']
}

/** The basis of a refusal of `draft`, taken when it is shown (the draft is locked until then). */
export function problemBasis(draft: Draft): ProblemBasis {
  const { type, title, spaceId, tags, coverUrl, media, body } = draft
  return { type, title, spaceId, tags, coverUrl, media, body }
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a === b || (a.length === b.length && a.every((item, index) => item === b[index]))

/** Whether `field` still holds the value its problems were found in. */
function unchanged(field: PublishField, basis: ProblemBasis, draft: Draft): boolean {
  switch (field) {
    case 'author':
      return true
    case 'title':
      return draft.title === basis.title
    case 'space':
      return draft.spaceId === basis.spaceId
    case 'tags':
      return sameList(draft.tags, basis.tags)
    case 'cover':
      return draft.coverUrl === basis.coverUrl
    case 'media':
      return sameList(draft.media, basis.media)
    case 'body':
      return draftBodiesEqual(draft.body, basis.body)
    default: {
      const unknown: never = field
      return unknown
    }
  }
}

/**
 * The problems of a refusal that still hold for `draft`: none once its type changed (the checks
 * differ by type), and none of a field whose value changed. Nothing new is found here: what the
 * draft holds now is checked at the next press.
 */
export function liveProblems(
  problems: readonly PublishProblem[],
  basis: ProblemBasis | null,
  draft: Draft,
): PublishProblem[] {
  if (problems.length === 0 || basis === null) return [...problems]
  if (draft.type !== basis.type) return []
  const kept = new Map<PublishField, boolean>()
  return problems.filter((problem) => {
    let keep = kept.get(problem.field)
    if (keep === undefined) {
      keep = unchanged(problem.field, basis, draft)
      kept.set(problem.field, keep)
    }
    return keep
  })
}
