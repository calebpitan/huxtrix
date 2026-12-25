import type { PublishProblem } from '@hux/trpc'

import { describe, expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import { initialDraft } from '@/compositions/editor/draft-store'

import { liveProblems, problemBasis } from './problem-basis'

const body = [{ type: 'p', children: [{ text: 'Words' }] }]
const draft: Draft = {
  ...initialDraft,
  type: 'article',
  title: '',
  spaceId: null,
  tags: ['a', 'b', 'c', 'd', 'e', 'f'],
  body,
}
const problems: PublishProblem[] = [
  { field: 'author', reason: 'author-no-username' },
  { field: 'title', reason: 'title-missing' },
  { field: 'space', reason: 'space-missing' },
  { field: 'tags', reason: 'tags-too-many' },
  { field: 'body', reason: 'body-link-invalid' },
]
const fields = (draftNow: Draft) =>
  liveProblems(problems, problemBasis(draft), draftNow).map((problem) => problem.field)

test('with nothing changed, every problem holds', () => {
  expect(fields(draft)).toEqual(['author', 'title', 'space', 'tags', 'body'])
})

test.for([
  ['title', { title: 'A title' }],
  ['space', { spaceId: '01JF0000000000000000SPACE1' }],
  ['tags', { tags: ['a'] }],
  ['body', { body: [{ type: 'p', children: [{ text: 'Other words' }] }] }],
] satisfies [string, Partial<Draft>][])(
  'a change of the %s drops its problems only',
  ([field, change]) => {
    expect(fields({ ...draft, ...change })).toEqual(
      ['author', 'title', 'space', 'tags', 'body'].filter((item) => item !== field),
    )
  },
)

test('a change of type drops every problem, both ways', () => {
  expect(fields({ ...draft, type: 'post' })).toEqual([])
  const post: Draft = { ...draft, type: 'post' }
  expect(
    liveProblems([{ field: 'body', reason: 'post-body-not-short' }], problemBasis(post), {
      ...post,
      type: 'article',
    }),
  ).toEqual([])
})

test('the same values in new arrays are no change (a save may give the draft back rebuilt)', () => {
  expect(fields({ ...draft, tags: [...draft.tags], body: structuredClone(body) })).toEqual([
    'author',
    'title',
    'space',
    'tags',
    'body',
  ])
})

test('a refusal with no basis (none recorded) shows as it is', () => {
  expect(liveProblems(problems, null, { ...draft, type: 'post' })).toEqual(problems)
})

describe('a problem found in more than one value goes when any of them changes', () => {
  const post: Draft = { ...draft, type: 'post', body: [{ type: 'p', children: [{ text: '' }] }] }
  const live = (problem: PublishProblem, from: Draft, now: Draft) =>
    liveProblems([problem], problemBasis(from), now)

  test('an empty post that gets an image (body-empty reads the gallery too)', () => {
    const empty: PublishProblem = { field: 'body', reason: 'body-empty' }
    expect(live(empty, post, post)).toEqual([empty])
    expect(live(empty, post, { ...post, media: [{ uploadId: 'up-one' }] })).toEqual([])
  })

  const many: PublishProblem = { field: 'body', reason: 'body-too-many-images' }
  const bodyChange: Partial<Draft> = { body: [{ type: 'p', children: [{ text: 'x' }] }] }

  test.for([
    ['an article', 'its cover', draft, { cover: { uploadId: 'up-cover', replaces: null } }],
    ['an article', 'its body', draft, bodyChange],
    ['a post', 'its gallery', post, { media: [{ uploadId: 'up-one' }] }],
    ['a post', 'its body', post, bodyChange],
  ] as [string, string, Draft, Partial<Draft>][])(
    'too many images on %s, then a change of %s (the budget counts both)',
    ([, , refused, change]) => {
      expect(live(many, refused, refused)).toEqual([many])
      expect(live(many, refused, { ...refused, ...change })).toEqual([])
    },
  )

  test('a problem of one value only stays when another changes', () => {
    const long: PublishProblem = { field: 'body', reason: 'post-too-long' }
    expect(live(long, post, { ...post, media: [{ uploadId: 'up-one' }] })).toEqual([long])
  })
})

test('a changed cover drops the cover’s problems', () => {
  const cover: PublishProblem = { field: 'cover', reason: 'image-not-usable' }
  const withCover: Draft = { ...draft, cover: { assetId: 'asset-cover' } }
  expect(liveProblems([cover], problemBasis(withCover), withCover)).toEqual([cover])
  expect(liveProblems([cover], problemBasis(withCover), { ...withCover, cover: null })).toEqual([])
})

test('a changed gallery drops the gallery’s problems', () => {
  const post: Draft = { ...draft, type: 'post', media: [{ uploadId: 'up-one' }] }
  const gallery: PublishProblem = { field: 'media', reason: 'image-not-usable' }
  expect(liveProblems([gallery], problemBasis(post), post)).toEqual([gallery])
  expect(liveProblems([gallery], problemBasis(post), { ...post, media: [] })).toEqual([])
})

test('the same pictures in new objects are no change; another order is one', () => {
  const one = { assetId: 'asset-one' }
  const two = { uploadId: 'up-two' }
  const post: Draft = { ...draft, type: 'post', media: [one, two] }
  const gallery: PublishProblem = { field: 'media', reason: 'image-not-usable' }
  const basis = problemBasis(post)
  expect(liveProblems([gallery], basis, { ...post, media: [{ ...one }, { ...two }] })).toEqual([
    gallery,
  ])
  expect(liveProblems([gallery], basis, { ...post, media: [two, one] })).toEqual([])
})

test('a problem comes back when its field holds the refused value again', () => {
  const basis = problemBasis(draft)
  const title: PublishProblem = { field: 'title', reason: 'title-missing' }
  expect(liveProblems([title], basis, { ...draft, title: 'A title' })).toEqual([])
  expect(liveProblems([title], basis, { ...draft, title: '' })).toEqual([title])
})

test('a body problem goes when a block is added, and comes back when the body is as refused', () => {
  const basis = problemBasis(draft)
  const link: PublishProblem[] = [{ field: 'body', reason: 'body-link-invalid' }]
  const added = [...body, { type: 'p', children: [{ text: 'More' }] }]
  expect(liveProblems(link, basis, { ...draft, body: added })).toEqual([])
  // A block removed: the body refused had two.
  expect(liveProblems(link, problemBasis({ ...draft, body: added }), draft)).toEqual([])
  // Undone: the same blocks, in new objects.
  expect(liveProblems(link, basis, { ...draft, body: structuredClone(body) })).toEqual(link)
})

test('every problem comes back when the type is switched back', () => {
  const basis = problemBasis(draft)
  expect(liveProblems(problems, basis, { ...draft, type: 'post' })).toEqual([])
  expect(liveProblems(problems, basis, { ...draft, type: 'article' })).toEqual(problems)
})

test('a 400-block body with one block changed: only that block is serialised, once for all readers', () => {
  const blocks = Array.from({ length: 400 }, (_, index) => ({
    type: 'p',
    children: [{ text: `Block ${index}` }],
  }))
  const refused: Draft = { ...draft, body: blocks }
  const edited: Draft = {
    ...refused,
    // As the editor does: every block shared but the one typed in.
    body: blocks.map((block, index) =>
      index === 200 ? { type: 'p', children: [{ text: 'Block 200!' }] } : block,
    ),
  }
  const bodyProblem: PublishProblem[] = [{ field: 'body', reason: 'body-link-invalid' }]
  const basis = problemBasis(refused)
  const stringify = vi.spyOn(JSON, 'stringify')

  // Ten readers render with the same draft.
  for (let reader = 0; reader < 10; reader++) {
    expect(liveProblems(bodyProblem, basis, edited)).toEqual([])
  }

  expect(stringify.mock.calls.length).toBeLessThanOrEqual(2)
  for (const [value] of stringify.mock.calls) expect(value).not.toBe(edited.body)
  stringify.mockRestore()
})
