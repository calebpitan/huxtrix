import type { PublishProblem } from '@hux/trpc'

import { expect, test } from 'vitest'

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
