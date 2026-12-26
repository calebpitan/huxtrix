import { runInNewContext } from 'node:vm'

import { describe, expect, test } from 'vitest'

import {
  EQUATION_MAX_COUNT,
  EQUATION_MAX_LENGTH,
  PUBLISH_MAX_DEPTH,
  READABLE_MAX_NODES,
} from './limits'
import { type PublishableBodyOptions, checkPublishableBody } from './publishable'
import { readableBody } from './readable'

const ARTICLE: PublishableBodyOptions = { kind: 'article', hasMedia: false }
const POST: PublishableBodyOptions = { kind: 'post', hasMedia: false }
const ASSET = '01JFZ3Q8V4K2M5N7P9R1S3T5V7'

const t = (text: string, marks: Record<string, boolean> = {}) => ({ text, ...marks })
const p = (...children: unknown[]) => ({ type: 'p', children })
const img = (extra: Record<string, unknown> = {}) => ({
  type: 'img',
  assetId: ASSET,
  children: [t('')],
  ...extra,
})
const link = (url: string, text = 'link', extra: Record<string, unknown> = {}) => ({
  type: 'a',
  url,
  children: [t(text)],
  ...extra,
})
const equation = (tex: string) => ({ type: 'equation', texExpression: tex, children: [t('')] })
const code = (...lines: string[]) => ({
  type: 'code_block',
  lang: 'typescript',
  children: lines.map((line) => ({ type: 'code_line', children: [t(line)] })),
})

const check = (body: unknown, options = ARTICLE, format = 1) =>
  checkPublishableBody(body, format, options)
const reasons = (body: unknown, options = ARTICLE) =>
  check(body, options).problems.map((problem) =>
    problem.block ? `${problem.reason}:${problem.block}` : problem.reason,
  )

describe('a body publish accepts', () => {
  test('every type the editor writes, with ids, in its place', () => {
    const body = [
      { ...p(t('Hello, '), t('bold', { bold: true }), link('https://example.test')), id: 'a1' },
      { type: 'h1', children: [t('One')] },
      { type: 'h2', children: [t('Two')] },
      { type: 'h3', children: [t('Three')] },
      { type: 'blockquote', children: [p(t('quoted'))] },
      { type: 'hr', children: [t('')] },
      img(),
      code('const x = 1', ''),
      equation('x^2'),
      p(t('a '), { type: 'inline_equation', texExpression: 'y', children: [t('')] }),
      {
        type: 'ul',
        children: [
          {
            type: 'li',
            children: [
              { type: 'lic', children: [t('item')] },
              {
                type: 'ol',
                children: [{ type: 'li', children: [{ type: 'lic', children: [t('n')] }] }],
              },
            ],
          },
        ],
      },
      {
        type: 'taskList',
        children: [
          { type: 'li', checked: true, children: [{ type: 'lic', children: [t('task')] }] },
        ],
      },
    ]
    expect(check(body)).toEqual({ problems: [], imageIds: [ASSET] })
  })

  test('a code block over the colouring budget, drawn plain', () => {
    expect(reasons([code('x'.repeat(20_000))])).toEqual([])
  })

  test('marks set to false, and marks on a code line, which is drawn as plain text', () => {
    expect(reasons([p(t('x', { bold: false }))])).toEqual([])
    expect(
      reasons([
        {
          type: 'code_block',
          children: [{ type: 'code_line', children: [t('x', { bold: true })] }],
        },
      ]),
    ).toEqual([])
  })

  test('a key set to undefined, which JSON never stores (the editor leaves a link’s target so)', () => {
    const value = [
      p(
        t('x', { bold: undefined } as never),
        link('https://example.test', 'l', { target: undefined }),
      ),
    ]
    expect(reasons(value)).toEqual([])
    expect(reasons(value, POST)).toEqual([])
    expect(reasons([{ ...img(), url: undefined }])).toEqual([])
    expect(
      reasons([
        {
          type: 'ul',
          children: [
            { type: 'li', checked: undefined, children: [{ type: 'lic', children: [t('x')] }] },
          ],
        },
      ]),
    ).toEqual([])
  })

  test('a link’s target, which the editor writes on every pasted link', () => {
    const value = [p(t('see '), link('https://example.test', 'l', { target: '_blank' }))]
    expect(reasons(value)).toEqual([])
    expect(reasons(value, POST)).toEqual([])
  })
})

describe('empty: a reader would be shown nothing', () => {
  test.each<[string, unknown[], boolean]>([
    ['no blocks is empty', [], true],
    [
      'only rules is empty',
      [
        { type: 'hr', children: [t('')] },
        { type: 'hr', children: [t('')] },
      ],
      true,
    ],
    ['only empty paragraphs is empty', [p(t('')), p(t(''))], true],
    [
      'whitespace and zero-width characters only is empty',
      [p(t(' \t\u00a0\u200b\u200d\ufeff\u2060'))],
      true,
    ],
    ['a soft hyphen only is empty', [p(t('\u00AD'))], true],
    ['a Braille blank only is empty', [p(t('\u2800\u2800'))], true],
    ['a Hangul filler only is empty', [p(t('\u3164'))], true],
    ['a zero-width space only is empty', [p(t('\u200B'))], true],
    [
      'an emoji with a joiner and a variation selector is not empty',
      [p(t('\u2764\uFE0F\u200D\u{1F525}'))],
      false,
    ],
    ['one empty code block is empty', [code('', '  ')], true],
    ['an equation with no expression is empty', [equation('  ')], true],
    ['one equation with an expression is not empty', [equation('x')], false],
    ['one image is not empty', [img()], false],
    ['one code block with text is not empty', [code('x')], false],
    ['one word is not empty', [p(t('x'))], false],
  ])('%s', (_name, body, empty) => {
    expect(reasons(body).includes('body-empty')).toBe(empty)
  })

  test('a short post with a gallery may have no text', () => {
    expect(reasons([], { kind: 'post', hasMedia: true })).toEqual([])
    expect(reasons([], POST)).toEqual(['body-empty'])
  })
})

describe('what publish refuses, and the reason it gives', () => {
  test('a body format it does not know, or a shape the editor cannot open, is unreadable only', () => {
    expect(check([p(t('x'))], ARTICLE, 2).problems).toEqual([
      { reason: 'body-unreadable', path: [] },
    ])
    expect(reasons([{ type: 'p', children: [] }])).toEqual(['body-unreadable'])
    expect(reasons({ type: 'p' })).toEqual(['body-unreadable'])
    expect(reasons([t('a leaf at the top')])).toEqual(['body-unreadable'])
  })

  test.each<[string, unknown, string]>([
    ['a toggle', { type: 'toggle', children: [t('t')] }, 'toggle'],
    ['a callout', { type: 'callout', icon: '💡', children: [t('c')] }, 'callout'],
    ['a table of contents', { type: 'toc', children: [t('')] }, 'toc'],
    [
      'three columns',
      { type: 'column_group', children: [{ type: 'column', width: '33%', children: [p(t('x'))] }] },
      'columns',
    ],
    ['a date block', { type: 'date', date: '2026-12-18', children: [t('')] }, 'date'],
    [
      'a table',
      {
        type: 'table',
        children: [{ type: 'tr', children: [{ type: 'td', children: [p(t('c'))] }] }],
      },
      'table',
    ],
    ['an embed', { type: 'media_embed', url: 'https://x.test', children: [t('')] }, 'embed'],
    ['a fourth-level heading', { type: 'h4', children: [t('h')] }, 'heading'],
    ['a fifth-level heading', { type: 'h5', children: [t('h')] }, 'heading'],
    ['a sixth-level heading', { type: 'h6', children: [t('h')] }, 'heading'],
    [
      'a list from the / menu',
      { type: 'p', indent: 1, listStyleType: 'disc', children: [t('i')] },
      'list',
    ],
    ['an unknown type', { type: 'mystery', children: [t('m')] }, 'other'],
  ])('%s names its block', (_name, block, name) => {
    expect(reasons([p(t('before')), block])).toEqual([`body-unsupported-block:${name}`])
  })

  test('a date inside a line names it too', () => {
    expect(reasons([p(t('on '), { type: 'date', date: '2026-12-18', children: [t('')] })])).toEqual(
      ['body-unsupported-block:date'],
    )
  })

  test.each<[string, unknown]>([
    ['no asset id', { type: 'img', children: [t('')] }],
    ['an empty asset id', img({ assetId: '' })],
    [
      'an address instead of an asset',
      { type: 'img', url: 'blob:https://x.test/1', children: [t('')] },
    ],
    ['an address beside its asset', img({ url: 'https://x.test/a.png' })],
    ['a width', img({ width: 300 })],
    ['text inside', img({ children: [t('hidden')] })],
    ['inside a line', p(t('x'), img())],
    ['inside a list item', { type: 'ul', children: [{ type: 'li', children: [img()] }] }],
  ])('an image with %s is image-not-usable, never an unsupported block', (_name, block) => {
    expect(reasons([p(t('x')), block])).toEqual(['image-not-usable'])
  })

  test.each<[string, unknown]>([
    ['javascript:', link('javascript:alert(1)')],
    ['a relative address', link('/somewhere')],
    ['no address', { type: 'a', children: [t('x')] }],
    ['an address over 2,048 characters', link(`https://x.test/${'a'.repeat(2_048)}`)],
    ['a user name and password', link('https://user:pass@x.test/')],
    ['no text', link('https://x.test', '')],
    ['a key the table does not list', link('https://x.test', 'x', { rel: 'nofollow' })],
    ['a target that is not text', link('https://x.test', 'x', { target: 1 })],
  ])('a link with %s is body-link-invalid', (_name, inline) => {
    expect(reasons([p(t('see '), inline)])).toEqual(['body-link-invalid'])
  })

  test.each<[string, unknown]>([
    ['the suggestion mark on a leaf', p(t('x', { suggestion: true }))],
    ['a suggestion key on a leaf', p({ text: 'x', suggestion_abc: { type: 'insert' } })],
    ['the suggestion key on a block', { ...p(t('x')), suggestion: { type: 'remove', id: 's' } }],
  ])('%s is body-has-suggestions', (_name, block) => {
    expect(reasons([p(t('ok')), block])).toEqual(['body-has-suggestions'])
  })

  test.each<[string, unknown]>([
    ['an unknown mark', p(t('x', { color: true }))],
    ['a mark that is not a boolean', p({ text: 'x', bold: 'yes' })],
    ['a leaf straight in a quote', { type: 'blockquote', children: [t('x')] }],
    ['a block inside a line', p(t('x'), p(t('y')))],
    ['an unknown key on a paragraph', { ...p(t('x')), align: 'center' }],
    ['an id that is not a string', { ...p(t('x')), id: 7 }],
    [
      'a checked item outside a task list',
      {
        type: 'ul',
        children: [{ type: 'li', checked: true, children: [{ type: 'lic', children: [t('i')] }] }],
      },
    ],
    ['a list item outside a list', { type: 'li', children: [{ type: 'lic', children: [t('i')] }] }],
    ['a code line outside a code block', { type: 'code_line', children: [t('x')] }],
  ])('%s is an unsupported block', (_name, block) => {
    expect(reasons([p(t('ok')), block])).toEqual(['body-unsupported-block:other'])
  })

  test(`nesting past ${PUBLISH_MAX_DEPTH} levels is body-too-deep`, () => {
    const nest = (levels: number): unknown => {
      let node: unknown = p(t('deep'))
      for (let i = 1; i < levels; i++) node = { type: 'blockquote', children: [node] }
      return node
    }
    expect(reasons([nest(PUBLISH_MAX_DEPTH)])).toEqual([])
    expect(reasons([nest(PUBLISH_MAX_DEPTH + 1)])).toEqual(['body-too-deep'])
  })

  test(`more than ${READABLE_MAX_NODES} nodes is body-too-long`, () => {
    const fits = Array.from({ length: READABLE_MAX_NODES / 2 }, () => p(t('x')))
    expect(reasons(fits)).toEqual([])
    expect(reasons([...fits, p(t('x'))])).toEqual(['body-too-long'])
  })

  test(`${READABLE_MAX_NODES} nodes is accepted and drawn whole; one more is body-too-long`, () => {
    // A paragraph and its leaf are two nodes: 2,499 of them, then a last paragraph of one leaf
    // (5,000 nodes) or of two (5,001).
    const before = Array.from({ length: READABLE_MAX_NODES / 2 - 1 }, () => p(t('x')))
    const last = [...before, p(t('x'))]
    const over = [...before, p(t('x'), t('y', { bold: true }))]

    expect(reasons(last)).toEqual([])
    const drawn = readableBody(last, 1, new Map())
    expect(drawn).toMatchObject({ status: 'ok', truncated: false })
    expect(drawn.status === 'ok' ? drawn.nodes : []).toHaveLength(READABLE_MAX_NODES / 2)
    expect(reasons(over)).toEqual(['body-too-long'])
  })

  test('the equation budgets', () => {
    expect(reasons([equation('x'.repeat(EQUATION_MAX_LENGTH))])).toEqual([])
    expect(reasons([equation('x'.repeat(EQUATION_MAX_LENGTH + 1))])).toEqual([
      'body-equation-too-long',
    ])
    expect(reasons(Array.from({ length: EQUATION_MAX_COUNT }, () => equation('x')))).toEqual([])
    expect(reasons(Array.from({ length: EQUATION_MAX_COUNT + 1 }, () => equation('x')))).toEqual([
      'body-too-many-equations',
    ])
    expect(reasons(Array.from({ length: 3 }, () => equation('x'.repeat(3_400))))).toEqual([
      'body-too-many-equations',
    ])
  })
})

describe('a link’s text', () => {
  test.each([
    ['a zero-width space', '\u200B'],
    ['a soft hyphen', '\u00AD'],
    ['a Braille blank', '\u2800'],
    ['a Hangul filler', '\u3164'],
    ['spaces', '   '],
  ])('of %s only is body-link-invalid', (_name, text) => {
    expect(reasons([p(t('a '), link('https://example.test', text))])).toEqual(['body-link-invalid'])
  })

  test('of an emoji with a joiner and a variation selector is a link', () => {
    expect(reasons([p(link('https://example.test', '\u2764\uFE0F\u200D\u{1F525}'))])).toEqual([])
  })
})

describe('the answer', () => {
  test('names every problem, with its path, in document order, the budgets last', () => {
    const body = [
      p(t('x')),
      { type: 'toggle', children: [t('t')] },
      p(t('see '), link('javascript:x')),
      { type: 'blockquote', children: [p(t('q')), img({ url: 'x' })] },
    ]
    expect(check(body).problems).toEqual([
      { reason: 'body-unsupported-block', block: 'toggle', path: [1] },
      { reason: 'body-link-invalid', path: [2, 1] },
      { reason: 'image-not-usable', path: [3, 1] },
    ])
  })

  test('is the same list for the same body', () => {
    const body = [{ type: 'callout', children: [t('c')] }, p(t('x', { color: true }))]
    expect(check(body)).toEqual(check(structuredClone(body)))
  })

  test('lists each image once, in document order', () => {
    const other = '01JFZ3Q8V4K2M5N7P9R1S3T5V8'
    expect(check([img(), img({ assetId: other }), img()]).imageIds).toEqual([ASSET, other])
  })
})

describe('a short post', () => {
  const post = (...children: unknown[]) => [{ type: 'p', id: 'p1', children }]

  test.each<[string, string, boolean]>([
    ['280 characters', 'a'.repeat(280), true],
    ['281 characters', 'a'.repeat(281), false],
    ['a family emoji as one', `${'a'.repeat(279)}👨\u200d👩\u200d👧\u200d👦`, true],
    ['a flag as one', `${'a'.repeat(279)}🇳🇬`, true],
    ['combining marks with their letter', `${'a'.repeat(279)}e\u0301\u0302`, true],
    ['CRLF as one', `${'a'.repeat(278)}\r\nb`, true],
    ['a newline as one', `${'a'.repeat(278)}\nb`, true],
    ['trailing whitespace, counted as the composer counts it', `${'a'.repeat(280)} `, false],
  ])('%s', (_name, text, fits) => {
    expect(reasons(post(t(text)), POST)).toEqual(fits ? [] : ['post-too-long'])
  })

  test('a link counts as its text', () => {
    expect(reasons(post(t('a'.repeat(276)), link('https://x.test', 'four')), POST)).toEqual([])
  })

  test.each<[string, unknown[]]>([
    ['two paragraphs', [p(t('a')), p(t('b'))]],
    ['a heading', [{ type: 'h1', children: [t('a')] }]],
    ['an image in the body', [p(t('a')), img()]],
    ['a mark the composer has no button for', post(t('a', { bold: true }))],
  ])('with %s, holds more than the composer shows', (_name, body) => {
    expect(reasons(body, POST)).toEqual(['post-body-not-short'])
  })

  test('the code mark and an invalid link are the composer’s, and checked as usual', () => {
    expect(reasons(post(t('x', { code: true })), POST)).toEqual([])
    expect(reasons(post(t('x '), link('ftp://x.test')), POST)).toEqual(['body-link-invalid'])
  })
})

describe('the patterns the check runs on an author’s text', () => {
  test.each([
    ['a million spaces, then a letter', `${' '.repeat(1_000_000)}x`],
    ['a million zero-width joiners and spaces, then a letter', `${'\u200D '.repeat(500_000)}x`],
    [
      'a million Braille blanks and soft hyphens, then a letter',
      `${'\u2800\u00AD'.repeat(500_000)}x`,
    ],
  ])('the blank test reads %s within a second', (_name, text) => {
    // A running regex ignores the test timeout; the context's timeout interrupts it.
    const result = runInNewContext(
      'check([{ type: "p", children: [{ text }] }], 1, options).problems',
      { check: checkPublishableBody, text, options: ARTICLE },
      { timeout: 1_000 },
    ) as unknown[]
    expect(result).toEqual([])
  })
})
