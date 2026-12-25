import { EQUATION_MAX_LENGTH, MEDIA_LIMIT, POST_IMAGE_LIMIT, TAG_LIMIT } from '@hux/content'

import { expect, test } from 'vitest'

import { initialDraft } from '@/compositions/editor/draft-store'

import { publishProblemText } from './problem-copy'

const article = { ...initialDraft, type: 'article' as const }

test.for([
  ['toggle', 'Toggle lists can’t be published yet. Remove them, then publish.'],
  ['table', 'Tables can’t be published yet. Remove them, then publish.'],
  ['heading', 'Headings smaller than heading 3 can’t be published yet. Remove them, then publish.'],
  ['toc', 'A table of contents can’t be published yet. Remove it, then publish.'],
] as const)('a %s block is named, with the right pronoun', ([block, text]) => {
  expect(
    publishProblemText({ field: 'body', reason: 'body-unsupported-block', block }, article),
  ).toBe(text)
})

test('the limits in the copy are the limits the check uses', () => {
  const text = (reason: Parameters<typeof publishProblemText>[0]['reason']) =>
    publishProblemText({ field: 'body', reason }, article)
  expect(text('tags-too-many')).toContain(String(TAG_LIMIT))
  expect(text('media-too-many')).toContain(String(MEDIA_LIMIT))
  expect(text('body-too-many-images')).toContain(POST_IMAGE_LIMIT.toLocaleString('en-US'))
  expect(text('body-equation-too-long')).toContain(EQUATION_MAX_LENGTH.toLocaleString('en-US'))
})

test('a post that holds more than its one paragraph is told to make it an article, not to edit', () => {
  const text = publishProblemText({ field: 'body', reason: 'post-body-not-short' }, article)
  expect(text).toMatch(/Make it an article to publish all of it/)
  expect(text).not.toMatch(/Edit/)
})
