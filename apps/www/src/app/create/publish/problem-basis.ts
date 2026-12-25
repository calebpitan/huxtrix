import type { PublishProblem } from '@hux/trpc'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import { draftBodiesEqual } from '@/compositions/editor/draft-body'
import { sameRef } from '@/compositions/editor/draft-store'
import type { ImageRef } from '@/lib/uploads/images'

/**
 * The values a refusal was found in: the draft's type, and each checked field's value. A problem
 * is shown only while every value its check read still holds (`liveProblems`).
 */
export interface ProblemBasis {
  type: Draft['type']
  title: string
  spaceId: string | null
  tags: readonly string[]
  cover: ImageRef | null
  media: readonly ImageRef[]
  body: Draft['body']
}

/** The basis of a refusal of `draft`, taken when it is shown (the draft is locked until then). */
export function problemBasis(draft: Draft): ProblemBasis {
  const { type, title, spaceId, tags, cover, media, body } = draft
  return { type, title, spaceId, tags, cover, media, body }
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a === b || (a.length === b.length && a.every((item, index) => item === b[index]))

type BasisValue = Exclude<keyof ProblemBasis, 'type'>

/**
 * The values a problem's check reads: its field's own, and for three reasons a second (the type is
 * read by every check, and a change of it drops them all). Listed in docs/internal/publish.md.
 */
function valuesRead(problem: PublishProblem, type: Draft['type']): readonly BasisValue[] {
  switch (problem.reason) {
    // A post's gallery stands in for its text: the body check drops `body-empty` when it has one.
    case 'body-empty':
      return type === 'post' ? ['body', 'media'] : ['body']
    // The image budget counts the body's images with an article's cover or a post's gallery.
    case 'body-too-many-images':
      return type === 'post' ? ['body', 'media'] : ['body', 'cover']
    default:
      break
  }
  switch (problem.field) {
    case 'author':
      return []
    case 'title':
      return ['title']
    case 'space':
      return ['spaceId']
    case 'tags':
      return ['tags']
    case 'cover':
      return ['cover']
    case 'media':
      return ['media']
    case 'body':
      return ['body']
    default: {
      const unknown: never = problem.field
      return unknown
    }
  }
}

/**
 * The last body each basis was compared with, and the answer: every reader of the view filters on
 * each render with the same draft, so a body is compared once per change, not once per reader.
 */
const bodyAnswers = new WeakMap<ProblemBasis, { body: Draft['body']; equal: boolean }>()

function sameBody(basis: ProblemBasis, body: Draft['body']): boolean {
  const last = bodyAnswers.get(basis)
  if (last?.body === body) return last.equal
  const equal = draftBodiesEqual(body, basis.body)
  bodyAnswers.set(basis, { body, equal })
  return equal
}

/** Whether the draft still holds `value` as the refusal found it. */
function unchanged(value: BasisValue, basis: ProblemBasis, draft: Draft): boolean {
  switch (value) {
    case 'title':
      return draft.title === basis.title
    case 'spaceId':
      return draft.spaceId === basis.spaceId
    case 'tags':
      return sameList(draft.tags, basis.tags)
    // An image is the same while it is the same upload or the same stored asset.
    case 'cover':
      return sameRef(draft.cover, basis.cover)
    case 'media':
      return (
        draft.media === basis.media ||
        (draft.media.length === basis.media.length &&
          draft.media.every((ref, index) => sameRef(ref, basis.media[index] ?? null)))
      )
    case 'body':
      return sameBody(basis, draft.body)
    default: {
      const unknown: never = value
      return unknown
    }
  }
}

/**
 * The problems of a refusal that still hold for `draft`: none once its type changed (the checks
 * differ by type), and none whose check read a value that changed since. Nothing new is found
 * here: what the draft holds now is checked at the next press. A value changed back to the one
 * refused brings its problems back, since they hold again.
 */
export function liveProblems(
  problems: readonly PublishProblem[],
  basis: ProblemBasis | null,
  draft: Draft,
): PublishProblem[] {
  if (problems.length === 0 || basis === null) return [...problems]
  if (draft.type !== basis.type) return []
  const kept = new Map<BasisValue, boolean>()
  const holds = (value: BasisValue) => {
    let keep = kept.get(value)
    if (keep === undefined) {
      keep = unchanged(value, basis, draft)
      kept.set(value, keep)
    }
    return keep
  }
  return problems.filter((problem) => valuesRead(problem, basis.type).every(holds))
}
