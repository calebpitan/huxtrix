import { describe, expect, test } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import type { SpaceChoice, SpacesState } from '@/compositions/editor/chosen-space'
import { initialDraft } from '@/compositions/editor/draft-store'

import { localPublishProblems } from './local-check'

const SPACE = '01JF0000000000000000SPACE1'
const spaces = [{ id: SPACE, slug: 'tech', name: 'Tech' }] as unknown as SpaceChoice[]

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })

function article(draft: Partial<Draft> = {}): Draft {
  return {
    ...initialDraft,
    type: 'article',
    title: 'A title',
    spaceId: SPACE,
    body: [paragraph('Some words.')],
    ...draft,
  }
}

function post(draft: Partial<Draft> = {}): Draft {
  return { ...initialDraft, type: 'post', body: [paragraph('Hello')], ...draft }
}

const check = (draft: Draft, spacesState: SpacesState = 'ready') =>
  localPublishProblems(draft, { spaces, spacesState })

const reasons = (draft: Draft, spacesState: SpacesState = 'ready') =>
  check(draft, spacesState).map((problem) => `${problem.field} ${problem.reason}`)

describe('an article', () => {
  test('with a title, a space and some words: nothing to refuse', () => {
    expect(check(article())).toEqual([])
  })

  test('a blank title, by the server rule (invisible characters count as blank)', () => {
    expect(reasons(article({ title: ' \u200B\u2800 ' }))).toEqual(['title title-missing'])
  })

  test('no space', () => {
    expect(reasons(article({ spaceId: null }))).toEqual(['space space-missing'])
  })

  test('a space the loaded list does not hold is not found; while loading or failed, the server decides', () => {
    const gone = article({ spaceId: '01JF00000000000000000GONE1' })
    expect(reasons(gone, 'ready')).toEqual(['space space-not-found'])
    expect(reasons(gone, 'loading')).toEqual([])
    expect(reasons(gone, 'error')).toEqual([])
  })

  test('six tags, counted after normalising (two spellings of one tag are one)', () => {
    expect(reasons(article({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] }))).toEqual([
      'tags tags-too-many',
    ])
    expect(reasons(article({ tags: ['a', 'A ', 'b', 'c', 'd', 'e'] }))).toEqual([])
  })

  test('a gallery from the composer is refused, not dropped', () => {
    expect(reasons(article({ media: [{ assetId: 'one' }] }))).toEqual(['media article-has-gallery'])
  })

  test('an empty body', () => {
    expect(reasons(article({ body: [paragraph('')] }))).toEqual(['body body-empty'])
    expect(reasons(article({ body: '' }))).toEqual(['body body-empty'])
  })

  test('a block the reader cannot show is named', () => {
    const toggle = { type: 'toggle', children: [{ text: 'Hidden' }] }
    expect(check(article({ body: [paragraph('x'), toggle] }))).toEqual([
      { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
    ])
  })

  test('an image still only in this browser is checked as the save sends it: left out', () => {
    const local = { type: 'img', url: 'blob:http://localhost/1', children: [{ text: '' }] }
    expect(check(article({ body: [paragraph('Words'), local] }))).toEqual([])
  })

  test('problems come in the server’s field order', () => {
    expect(reasons(article({ title: '', spaceId: null, body: [], tags: [...'abcdef'] }))).toEqual([
      'title title-missing',
      'space space-missing',
      'tags tags-too-many',
      'body body-empty',
    ])
  })
})

describe('a short post', () => {
  test('needs no title and no space', () => {
    expect(check(post())).toEqual([])
  })

  test('an empty post', () => {
    expect(reasons(post({ body: [paragraph('  ')] }))).toEqual(['body body-empty'])
  })

  test('a gallery with no text is a post', () => {
    expect(check(post({ body: [paragraph('')], media: [{ assetId: 'one' }] }))).toEqual([])
  })

  test('eleven images', () => {
    const media = Array.from({ length: 11 }, (_, index) => ({ assetId: `asset-${index}` }))
    expect(reasons(post({ media }))).toEqual(['media media-too-many'])
  })

  test('281 characters, by the composer’s count', () => {
    expect(reasons(post({ body: [paragraph('x'.repeat(280))] }))).toEqual([])
    expect(reasons(post({ body: [paragraph('x'.repeat(281))] }))).toEqual(['body post-too-long'])
  })

  test('an article body that the composer does not show', () => {
    const body = [{ type: 'h1', children: [{ text: 'Heading' }] }, paragraph('Words')]
    expect(reasons(post({ body }))).toEqual(['body post-body-not-short'])
  })

  test('a space the loaded list does not hold', () => {
    expect(reasons(post({ spaceId: '01JF00000000000000000GONE1' }))).toEqual([
      'space space-not-found',
    ])
  })
})

test('a body that is not a JSON array cannot be opened, so it cannot be published', () => {
  expect(reasons(article({ body: 'not json' }))).toEqual(['body body-unreadable'])
})
