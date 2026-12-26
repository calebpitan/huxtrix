import { describe, expect, test } from 'vitest'

import { readableBody } from './body/readable'
import type { ReadableBlock } from './body/types'
import { excerptOf, publishedBodyText, publishedWordCount } from './excerpt'
import { EXCERPT_MAX_LENGTH } from './limits'

const t = (text: string) => ({ text })
const p = (...texts: string[]) => ({ type: 'p', children: texts.map(t) })

function nodesOf(body: unknown[]): ReadableBlock[] {
  const read = readableBody(body, 1, new Map())
  if (read.status !== 'ok') throw new Error('unreadable')
  return read.nodes
}

const points = (text: string) => Array.from(text).length

describe('publishedBodyText', () => {
  test('every block, with links as their text, and no equation or image', () => {
    const nodes = nodesOf([
      { type: 'h1', children: [t('Title')] },
      {
        type: 'p',
        children: [
          t('see '),
          { type: 'a', url: 'https://x.test', children: [t('this')] },
          t(' now'),
          { type: 'inline_equation', texExpression: 'x^2', children: [t('')] },
        ],
      },
      { type: 'equation', texExpression: 'E=mc^2', children: [t('')] },
      { type: 'img', assetId: '01JFZ3Q8V4K2M5N7P9R1S3T5V7', children: [t('')] },
      {
        type: 'ul',
        children: [{ type: 'li', children: [{ type: 'lic', children: [t('item')] }] }],
      },
    ])
    expect(publishedBodyText(nodes)).toBe('Title see this now item')
  })

  test('whitespace is collapsed, line breaks included', () => {
    expect(publishedBodyText(nodesOf([p('one\ntwo  three\t')]))).toBe('one two three')
  })

  test('an empty body is empty', () => {
    expect(publishedBodyText([])).toBe('')
  })
})

describe('excerptOf', () => {
  test('an article with a subtitle: the subtitle, collapsed', () => {
    const nodes = nodesOf([p('the body')])
    expect(excerptOf({ type: 'article', subtitle: '  A   subtitle\n here ', nodes })).toBe(
      'A subtitle here',
    )
  })

  test('an article with no subtitle: its first top-level paragraph with text', () => {
    const nodes = nodesOf([
      { type: 'h1', children: [t('A heading')] },
      p('   '),
      { type: 'blockquote', children: [p('a quote')] },
      p('The first ', 'paragraph.'),
      p('The second.'),
    ])
    expect(excerptOf({ type: 'article', subtitle: ' ', nodes })).toBe('The first paragraph.')
  })

  test('an article with no paragraph of text: empty', () => {
    const nodes = nodesOf([{ type: 'h1', children: [t('Only a heading')] }])
    expect(excerptOf({ type: 'article', subtitle: '', nodes })).toBe('')
  })

  test('a short post: its text, whatever its subtitle', () => {
    const nodes = nodesOf([p('just\nthis')])
    expect(excerptOf({ type: 'post', subtitle: 'left over', nodes })).toBe('just this')
  })

  test.each([
    ['exactly 300 code points: as it is', 'a'.repeat(300), 'a'.repeat(300)],
    ['301: cut to 299 and the ellipsis', 'a'.repeat(301), `${'a'.repeat(299)}…`],
    [
      'an emoji that would cross the limit goes whole',
      `${'a'.repeat(298)}👨‍👩‍👧‍👦b`,
      `${'a'.repeat(298)}…`,
    ],
    ['a letter with its marks goes whole', `${'a'.repeat(297)}é̂xyz`, `${'a'.repeat(297)}…`],
    ['a space before the cut goes', `${'a'.repeat(298)} ${'b'.repeat(10)}`, `${'a'.repeat(298)}…`],
  ])('%s', (_name, subtitle, excerpt) => {
    const result = excerptOf({ type: 'article', subtitle, nodes: [] })
    expect(result).toBe(excerpt)
    expect(points(result)).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH)
  })

  test('a long short post is clipped the same way', () => {
    const result = excerptOf({
      type: 'post',
      subtitle: '',
      nodes: nodesOf([p('word '.repeat(100))]),
    })
    expect(points(result)).toBe(EXCERPT_MAX_LENGTH)
    expect(result.endsWith('…')).toBe(true)
  })
})

describe('publishedWordCount', () => {
  test('the title, the subtitle and the body text, as the editor counts them', () => {
    expect(publishedWordCount('A title', 'its subtitle', 'one two three')).toBe(7)
    expect(publishedWordCount('', '', '')).toBe(0)
    expect(publishedWordCount('', '', 'just the post')).toBe(3)
  })
})
