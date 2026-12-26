// Post and Article are one-way and lose nothing: the composer edits the paragraph it shows and
// keeps every other node; turning a post into an article appends the gallery's references.
import { describe, expect, test } from 'vitest'

import {
  articleBodyFromPost,
  postParagraphValue,
  serializePostBody,
  shownParagraphIndex,
} from './body'

const p = (text: string) => ({ type: 'p', children: [{ text }] })
const h2 = (text: string) => ({ type: 'h2', children: [{ text }] })
const img = (ref: { assetId: string } | { uploadId: string }) => ({
  type: 'img',
  ...ref,
  children: [{ text: '' }],
})

const article = [
  p(''),
  p('Intro'),
  h2('Setup'),
  img({ assetId: 'A' }),
  p('More words'),
  img({ uploadId: 'up-1' }),
  { type: 'code_block', children: [{ type: 'code_line', children: [{ text: 'x = 1' }] }] },
]

describe('the composer on an article body', () => {
  test('shows the first paragraph with text', () => {
    const body = JSON.stringify(article)
    expect(shownParagraphIndex(body)).toBe(1)
    expect(postParagraphValue(body)).toEqual([p('Intro')])
  })

  test('a character typed changes that paragraph and keeps every other node, in order', () => {
    const body = JSON.stringify(article)
    const index = shownParagraphIndex(body)

    const next = serializePostBody([p('Intro!')], body, index)

    expect(JSON.parse(next)).toEqual([article[0], p('Intro!'), ...article.slice(2)])
  })

  test('emptying the shown paragraph keeps editing it, not the next one with text', () => {
    const body = JSON.stringify(article)
    const index = shownParagraphIndex(body)
    const emptied = serializePostBody([p('')], body, index)

    const next = serializePostBody([p('New')], emptied, index)

    expect(JSON.parse(next)).toEqual([article[0], p('New'), ...article.slice(2)])
  })

  test('a body with no paragraph gets it first; an empty body stays empty', () => {
    const images = JSON.stringify([img({ assetId: 'A' })])
    expect(JSON.parse(serializePostBody([p('Hi')], images, shownParagraphIndex(images)))).toEqual([
      p('Hi'),
      img({ assetId: 'A' }),
    ])
    expect(serializePostBody([p('')], '', -1)).toBe('')
    expect(serializePostBody([p('Hi')], '', -1)).toBe(JSON.stringify([p('Hi')]))
  })

  test('an empty paragraph beside an image keeps the body: the image is content', () => {
    const body = JSON.stringify([p('x'), img({ assetId: 'A' })])
    expect(JSON.parse(serializePostBody([p('')], body, 0))).toEqual([p(''), img({ assetId: 'A' })])
  })
})

describe('turning a post into an article', () => {
  test("keeps every node of the body and appends the gallery's references, in order", () => {
    const body = JSON.stringify(article)
    const media = [{ assetId: 'G1' }, { uploadId: 'up-2' }, { assetId: 'G3' }]

    expect(JSON.parse(articleBodyFromPost(body, media))).toEqual([
      ...article,
      img({ assetId: 'G1' }),
      img({ uploadId: 'up-2' }),
      img({ assetId: 'G3' }),
    ])
  })

  test('an empty post with a gallery becomes an empty paragraph and its images; with none, empty', () => {
    expect(JSON.parse(articleBodyFromPost('', [{ assetId: 'G1' }]))).toEqual([
      p(''),
      img({ assetId: 'G1' }),
    ])
    expect(articleBodyFromPost('', [])).toBe('')
  })

  test('no image node carries an address', () => {
    expect(articleBodyFromPost(JSON.stringify([p('Hi')]), [{ uploadId: 'up-1' }])).not.toMatch(
      /url/,
    )
  })
})
