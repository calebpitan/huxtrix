import { BODY_FORMAT, DRAFT_BODY_MAX_DEPTH } from '@hux/content'

import { describe, expect, test } from 'vitest'

import { type LoadedDraft, copyFromLoaded, readLoadedBody } from './loaded-draft'

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })

/** A body whose deepest container sits at `depth` (an even number), as the save counts depth. */
function bodyAtDepth(depth: number, leafExtra: Record<string, unknown> = {}) {
  // body array 1, element 2, children 3, ..., the leaf at `depth`.
  let node: Record<string, unknown> = { text: 'deep', ...leafExtra }
  for (let level = depth - 2; level >= 2; level -= 2) node = { type: 'p', children: [node] }
  return [node]
}

describe('readLoadedBody', () => {
  test('an empty body, or nodes with no text and no image, is the empty editor', () => {
    expect(readLoadedBody([], BODY_FORMAT)).toEqual({ body: '', issue: null })
    expect(readLoadedBody([paragraph('  ')], BODY_FORMAT)).toEqual({ body: '', issue: null })
  })

  test('a valid body is its JSON, as the editor stores it', () => {
    const body = [{ type: 'h2', children: [{ text: 'Intro' }] }, paragraph('Text.')]
    expect(readLoadedBody(body, BODY_FORMAT)).toEqual({ body: JSON.stringify(body), issue: null })
  })

  test('an image with no text is kept', () => {
    const body = [{ type: 'img', url: 'https://x.test/a.png', children: [{ text: '' }] }]
    expect(readLoadedBody(body, BODY_FORMAT).body).toBe(JSON.stringify(body))
  })

  test('a format this page does not know is unreadable', () => {
    expect(readLoadedBody([paragraph('Text.')], BODY_FORMAT + 1)).toEqual({
      body: '',
      issue: 'unreadable',
    })
  })

  test.for([
    ['not an array', { type: 'p', children: [{ text: 'x' }] }],
    ['a node that is not an object', ['text']],
    ['a top-level leaf', [{ text: 'loose' }]],
    ['an element with no children', [{ type: 'p' }]],
    ['an element with empty children', [{ type: 'p', children: [] }]],
    ['children that are not an array', [{ type: 'p', children: { text: 'x' } }]],
    ['a leaf without a string text', [{ type: 'p', children: [{ text: 3 }] }]],
    ['a null child', [{ type: 'p', children: [null] }]],
  ] as const)('%s is unreadable', ([, body]) => {
    expect(readLoadedBody(body, BODY_FORMAT).issue).toBe('unreadable')
  })

  test(`${DRAFT_BODY_MAX_DEPTH} levels open; ${DRAFT_BODY_MAX_DEPTH + 1} do not`, () => {
    expect(readLoadedBody(bodyAtDepth(DRAFT_BODY_MAX_DEPTH), BODY_FORMAT).issue).toBeNull()
    // One object more under the deepest leaf.
    const tooDeep = bodyAtDepth(DRAFT_BODY_MAX_DEPTH, { marks: {} })
    expect(readLoadedBody(tooDeep, BODY_FORMAT).issue).toBe('unreadable')
  })

  test('a very deep body does not overflow the stack', () => {
    expect(readLoadedBody(bodyAtDepth(200_000), BODY_FORMAT).issue).toBe('unreadable')
  })
})

describe('copyFromLoaded', () => {
  const loaded: LoadedDraft = {
    id: '01JF000000000000000000000A',
    revision: 4,
    type: 'article',
    title: 'Title',
    subtitle: 'Sub',
    body: [paragraph('Text.')],
    bodyFormat: BODY_FORMAT,
    spaceId: '01JF000000000000000000000S',
    tags: ['react', 'css'],
    visibility: 'space',
    rewardsEnabled: false,
    coverAssetId: '01JF000000000000000000000C',
    media: ['01JF000000000000000000000M'],
    images: null,
  }

  test('every field lands where the editor reads it; the cover and gallery as references', () => {
    expect(copyFromLoaded(loaded)).toEqual({
      draft: {
        type: 'article',
        title: 'Title',
        subtitle: 'Sub',
        body: JSON.stringify([paragraph('Text.')]),
        spaceId: '01JF000000000000000000000S',
        tags: ['react', 'css'],
        media: [{ assetId: '01JF000000000000000000000M' }],
        cover: { assetId: '01JF000000000000000000000C' },
        visibility: 'space',
        rewardsEnabled: false,
        scheduledAt: null,
      },
      revision: 4,
      stored: { coverAssetId: '01JF000000000000000000000C', media: ['01JF000000000000000000000M'] },
      bodyIssue: null,
      images: null,
    })
  })

  test('an unreadable body loads the other fields and sets the issue', () => {
    const copy = copyFromLoaded({ ...loaded, bodyFormat: 99 })
    expect(copy.bodyIssue).toBe('unreadable')
    expect(copy.draft).toMatchObject({ title: 'Title', body: '' })
  })
})
