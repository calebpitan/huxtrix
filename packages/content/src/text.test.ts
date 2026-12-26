import { describe, expect, test } from 'vitest'

import { countWords, graphemeCount, platePlainText } from './text'

describe('graphemeCount', () => {
  test.each([
    ['', 0],
    ['hello', 5],
    ['👨\u200d👩\u200d👧\u200d👦', 1],
    ['🇳🇬', 1],
    ['e\u0301\u0302\u0303', 1],
    ['é', 1],
    ['a\r\nb', 3],
    ['a\nb', 3],
    ['ab  ', 4],
  ])('%j is %i', (text, count) => {
    expect(graphemeCount(text)).toBe(count)
  })
})

describe('countWords', () => {
  test('is 0 for empty or blank text', () => {
    expect(countWords('')).toBe(0)
    expect(countWords(' \n\t ')).toBe(0)
  })

  test('splits on any run of whitespace', () => {
    expect(countWords('  one two\t\tthree\n\nfour ')).toBe(4)
  })
})

describe('platePlainText', () => {
  test('joins blocks with a newline and inline children with nothing', () => {
    const body = [
      { type: 'h1', children: [{ text: 'Title' }] },
      {
        type: 'p',
        children: [
          { text: 'Hello, ' },
          { type: 'a', url: 'https://x.test', children: [{ text: 'world' }] },
        ],
      },
      { type: 'blockquote', children: [{ type: 'p', children: [{ text: 'q' }] }] },
    ]

    expect(platePlainText(body)).toBe('Title\nHello, world\nq')
  })

  test('a link in a line is its text, with no break around it, so it counts as its characters', () => {
    const post = [
      {
        type: 'p',
        children: [
          { text: 'see ' },
          { type: 'a', url: 'https://x.test', children: [{ text: 'this' }] },
          { text: ' now' },
        ],
      },
    ]
    expect(platePlainText(post)).toBe('see this now')
    expect(graphemeCount(platePlainText(post))).toBe(12)
  })

  test('ignores values with neither text nor children', () => {
    expect(
      platePlainText([
        { type: 'p', children: [{ text: 'kept' }, { bold: true }, 42, { text: ' too' }] },
      ]),
    ).toBe('kept too')
    expect(platePlainText(null)).toBe('')
    expect(platePlainText('text')).toBe('')
  })

  test('a non-element between blocks still takes its place in the join', () => {
    expect(platePlainText([{ type: 'p', children: [{ text: 'a' }] }, 7, { text: 'b' }])).toBe(
      'a\n\nb',
    )
  })

  test('walks 100,000 levels without overflowing the stack', () => {
    let node: unknown = { text: 'deep' }
    for (let i = 0; i < 100_000; i++) node = { type: 'blockquote', children: [node] }
    expect(platePlainText([node])).toBe('deep')
  })
})
