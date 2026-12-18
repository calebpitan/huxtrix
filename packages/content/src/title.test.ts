import { describe, expect, test } from 'vitest'

import { readableBody } from './body/readable'
import { SHORT_POST_TITLE_LENGTH, readableText, shortPostTitle } from './title'

describe('shortPostTitle', () => {
  test('quotes the whole text when it fits', () => {
    expect(shortPostTitle('Ada Lovelace', 'Notes on the engine')).toBe(
      'Ada Lovelace: “Notes on the engine” — Huxtrix',
    )
  })

  test('collapses whitespace, line breaks included', () => {
    expect(shortPostTitle('Ada', '  one\n\ntwo\t three  ')).toBe('Ada: “one two three” — Huxtrix')
  })

  test(`cuts at ${SHORT_POST_TITLE_LENGTH} characters with an ellipsis`, () => {
    const text = 'a'.repeat(SHORT_POST_TITLE_LENGTH) + 'b'
    expect(shortPostTitle('Ada', text)).toBe(
      `Ada: “${'a'.repeat(SHORT_POST_TITLE_LENGTH)}…” — Huxtrix`,
    )
  })

  test('exactly the limit is not cut', () => {
    const text = 'a'.repeat(SHORT_POST_TITLE_LENGTH)
    expect(shortPostTitle('Ada', text)).toBe(`Ada: “${text}” — Huxtrix`)
  })

  test('never cuts inside a code point', () => {
    const text = '😀'.repeat(SHORT_POST_TITLE_LENGTH + 5)
    const title = shortPostTitle('Ada', text)
    expect(title).toBe(`Ada: “${'😀'.repeat(SHORT_POST_TITLE_LENGTH)}…” — Huxtrix`)
    expect(title).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  test.each(['', '   ', '\n\n'])('a post with no text (%j) is "Post by"', (text) => {
    expect(shortPostTitle('Ada Lovelace', text)).toBe('Post by Ada Lovelace — Huxtrix')
  })
})

describe('readableText', () => {
  function textOf(body: unknown) {
    const result = readableBody(body, 1, new Map())
    if (result.status !== 'ok') throw new Error('expected a readable body')
    return readableText(result.nodes)
  }

  test('joins blocks and keeps link text, leaving equations out', () => {
    const text = textOf([
      {
        type: 'p',
        children: [
          { text: 'Hello ' },
          { type: 'a', url: 'https://x.test', children: [{ text: 'world' }] },
        ],
      },
      { type: 'equation', texExpression: 'x^2', children: [{ text: '' }] },
      { type: 'blockquote', children: [{ type: 'p', children: [{ text: 'quoted' }] }] },
    ])
    expect(shortPostTitle('Ada', text)).toBe('Ada: “Hello world quoted” — Huxtrix')
  })

  test('stops near the limit on a long body', () => {
    const body = Array.from({ length: 1_000 }, () => ({
      type: 'p',
      children: [{ text: 'word '.repeat(20) }],
    }))
    expect(textOf(body).length).toBeLessThan(1_200)
  })
})
