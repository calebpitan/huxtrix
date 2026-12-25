import { describe, expect, test } from 'vitest'

import { isEmptyBody, jsonDepth, jsonEqual, toSavedBody, utf8Length } from './saved-body'

const limits = { maxBytes: 1_000_000, maxDepth: 64 }

const text = (value: string) => ({ text: value })
const paragraph = (...children: unknown[]) => ({ type: 'p', children })
const emptyParagraph = () => paragraph(text(''))
const image = (url: string) => ({ type: 'img', url, children: [text('')] })

function saved(value: unknown) {
  const result = toSavedBody(value, limits)
  if (result.kind !== 'body') throw new Error(`expected a body, got ${result.kind}`)
  return result
}

describe('blob images', () => {
  test('a blob image is left out at the top level and deep inside a container', () => {
    const value = [
      paragraph(text('one')),
      image('blob:http://127.0.0.1/a'),
      { type: 'blockquote', children: [paragraph(text('two')), image('blob:http://127.0.0.1/b')] },
    ]

    expect(saved(value).value).toEqual([
      paragraph(text('one')),
      { type: 'blockquote', children: [paragraph(text('two'))] },
    ])
  })

  test('an image with a saved url is kept', () => {
    const value = [paragraph(text('one')), image('https://cdn.example.test/a.png')]
    expect(saved(value).value).toEqual(value)
  })

  test('a group of two blob images is dropped with them', () => {
    const value = [
      paragraph(text('one')),
      { type: 'column_group', children: [image('blob:x/1'), image('blob:x/2')] },
    ]
    expect(saved(value).value).toEqual([paragraph(text('one'))])
  })

  test('a group with one blob and one saved image keeps the saved one', () => {
    const value = [
      paragraph(text('one')),
      { type: 'column_group', children: [image('blob:x/1'), image('https://cdn.example.test/2')] },
    ]
    expect(saved(value).value).toEqual([
      paragraph(text('one')),
      { type: 'column_group', children: [image('https://cdn.example.test/2')] },
    ])
  })

  test("the editor's value is not changed", () => {
    const value = [paragraph(text('one')), image('blob:x/1')]
    const before = structuredClone(value)
    const result = saved(value)

    expect(value).toEqual(before)
    expect(result.value).not.toBe(value)
    expect(result.value[0]).not.toBe(value[0])
  })

  test('a body of nothing but blob images is empty', () => {
    expect(saved([image('blob:x/1')]).json).toBe('[]')
  })
})

describe('empty by structure', () => {
  test('no nodes, or three empty paragraphs, are empty', () => {
    expect(isEmptyBody([])).toBe(true)
    expect(isEmptyBody([emptyParagraph(), emptyParagraph(), emptyParagraph()])).toBe(true)
    expect(saved([emptyParagraph(), emptyParagraph(), emptyParagraph()]).json).toBe('[]')
  })

  test.each([
    ['an equation alone', [{ type: 'equation', texExpression: 'x^2', children: [text('')] }]],
    ['a rule alone', [{ type: 'hr', children: [text('')] }]],
    [
      'an empty code block',
      [{ type: 'code_block', children: [{ type: 'code_line', children: [text('')] }] }],
    ],
    [
      'a code block with text',
      [{ type: 'code_block', children: [{ type: 'code_line', children: [text('x')] }] }],
    ],
    ['a paragraph with text', [paragraph(text('hello'))]],
    [
      'a paragraph holding an inline element',
      [paragraph(text(''), { type: 'a', url: 'https://x.test', children: [text('')] }, text(''))],
    ],
  ])('%s is not empty', (_name, value) => {
    expect(isEmptyBody(value)).toBe(false)
    expect(saved(value).value).toEqual(value)
  })
})

describe('plain JSON', () => {
  test('undefined keys disappear and NaN becomes null: nothing superjson would annotate', () => {
    const value = [{ type: 'p', id: undefined, width: Number.NaN, children: [text('a')] }]
    const result = saved(value)

    expect(result.value).toEqual([{ type: 'p', width: null, children: [text('a')] }])
    expect(Object.hasOwn(result.value[0] as object, 'id')).toBe(false)
    expect(result.json).toBe(JSON.stringify(result.value))
  })

  test('the size is the UTF-8 length of the JSON', () => {
    expect(utf8Length('a')).toBe(1)
    expect(utf8Length('é')).toBe(2)
    expect(utf8Length('😀')).toBe(4)

    const result = saved([paragraph(text('😀'))])
    expect(result.bytes).toBe(utf8Length(result.json))
    expect(result.bytes).toBe(result.json.length + 2)
  })
})

describe('limits', () => {
  test('a body over the byte limit is too large, and one at it is not', () => {
    const json = JSON.stringify([paragraph(text('x'))])
    const atLimit = { maxBytes: utf8Length(json), maxDepth: 64 }

    expect(toSavedBody([paragraph(text('x'))], atLimit).kind).toBe('body')
    expect(toSavedBody([paragraph(text('xy'))], atLimit)).toEqual({
      kind: 'too-large',
      bytes: utf8Length(json) + 1,
    })
  })

  test('depth counts arrays and objects, the body itself as one', () => {
    expect(jsonDepth('x')).toBe(0)
    expect(jsonDepth([])).toBe(1)
    expect(jsonDepth([{}])).toBe(2)
    // body > paragraph > children > leaf
    expect(jsonDepth([paragraph(text('a'))])).toBe(4)
  })

  test('a body deeper than the limit is too deep, and one at it is not', () => {
    const value = [paragraph(text('a'))]
    expect(toSavedBody(value, { maxBytes: 1_000, maxDepth: 4 }).kind).toBe('body')
    expect(toSavedBody(value, { maxBytes: 1_000, maxDepth: 3 }).kind).toBe('too-deep')
  })

  test('a body nested far past the limit is refused without overflowing the stack', () => {
    let node: unknown = text('deep')
    for (let index = 0; index < 200_000; index++) node = { type: 'blockquote', children: [node] }

    expect(toSavedBody([node], limits).kind).toBe('too-deep')
  })
})

describe('jsonEqual', () => {
  test('ignores the order of object keys', () => {
    expect(jsonEqual({ a: 1, b: [{ c: 'x', d: null }] }, { b: [{ d: null, c: 'x' }], a: 1 })).toBe(
      true,
    )
  })

  test.each([
    [{ a: 1 }, { a: 2 }],
    [{ a: 1 }, { a: 1, b: 1 }],
    [
      { a: 1, b: 1 },
      { a: 1, c: 1 },
    ],
    [
      [1, 2],
      [2, 1],
    ],
    [[1], { 0: 1 }],
    [null, {}],
    ['1', 1],
  ])('tells %j from %j', (a, b) => {
    expect(jsonEqual(a, b)).toBe(false)
  })
})
