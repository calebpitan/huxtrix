import { describe, expect, test } from 'vitest'

import {
  CODE_HIGHLIGHT_MAX_BLOCK,
  CODE_HIGHLIGHT_MAX_POST,
  EQUATION_MAX_COUNT,
  EQUATION_MAX_LENGTH,
  READABLE_MAX_DEPTH,
  READABLE_MAX_NODES,
} from './limits'
import { readableBody } from './readable'
import type { ReadableBlock, ReadableImageSource } from './types'

const NO_IMAGES = new Map<string, ReadableImageSource>()
const ASSET = '01JFZ3Q8V4K2M5N7P9R1S3T5V7'
const OTHER_ASSET = '01JFZ3Q8V4K2M5N7P9R1S3T5V8'
const SOURCE: ReadableImageSource = {
  url: 'https://images.example.test/i/a.jpg',
  width: 1200,
  height: 800,
  animated: false,
}

function read(body: unknown, images: ReadonlyMap<string, ReadableImageSource> = NO_IMAGES) {
  const result = readableBody(body, 1, images)
  if (result.status !== 'ok') throw new Error('expected a readable body')
  return result
}

function nodes(body: unknown, images?: ReadonlyMap<string, ReadableImageSource>) {
  return read(body, images).nodes
}

const p = (...children: unknown[]) => ({ type: 'p', children })
const t = (text: string, marks: Record<string, unknown> = {}) => ({ text, ...marks })

/** Every key at every level of a readable value, for "nothing else passes". */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => keysOf(item, into))
  else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      into.add(key)
      keysOf(item, into)
    }
  }
  return into
}

describe('the format', () => {
  test('an unknown bodyFormat is unreadable', () => {
    expect(readableBody([p(t('hi'))], 2, NO_IMAGES)).toEqual({ status: 'unreadable' })
    expect(readableBody([p(t('hi'))], 0, NO_IMAGES)).toEqual({ status: 'unreadable' })
  })

  test.each([null, 'text', 42, { type: 'p' }])('a non-array body (%j) is unreadable', (body) => {
    expect(readableBody(body, 1, NO_IMAGES)).toEqual({ status: 'unreadable' })
  })

  test('an empty body has no nodes', () => {
    expect(read([])).toEqual({ status: 'ok', nodes: [], truncated: false })
  })
})

describe('the types the editors write', () => {
  test('paragraphs keep their text and the allowed marks only', () => {
    const marks = {
      bold: true,
      italic: true,
      underline: true,
      strikethrough: true,
      code: true,
      subscript: true,
      superscript: true,
      highlight: true,
      kbd: true,
    }
    expect(nodes([p(t('all', marks), t('not true', { bold: 'yes', color: 'red' }))])).toEqual([
      p(t('all', marks), t('not true')),
    ])
  })

  test('h1 to h3 are kept, h4 to h6 become h3', () => {
    expect(
      nodes(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((type) => ({ type, children: [t(type)] }))),
    ).toEqual([
      { type: 'h1', children: [t('h1')] },
      { type: 'h2', children: [t('h2')] },
      { type: 'h3', children: [t('h3')] },
      { type: 'h3', children: [t('h4')] },
      { type: 'h3', children: [t('h5')] },
      { type: 'h3', children: [t('h6')] },
    ])
  })

  test('a blockquote holds blocks, or a paragraph of its inline text', () => {
    expect(
      nodes([
        { type: 'blockquote', children: [p(t('one')), p(t('two'))] },
        { type: 'blockquote', children: [t('loose')] },
      ]),
    ).toEqual([
      { type: 'blockquote', children: [p(t('one')), p(t('two'))] },
      { type: 'blockquote', children: [p(t('loose'))] },
    ])
  })

  test('hr is kept as a void block', () => {
    expect(nodes([{ type: 'hr', id: 'x', children: [t('')] }])).toEqual([
      { type: 'hr', children: [t('')] },
    ])
  })

  test('the short-post composer keeps a line break as \\n in the text (D10)', () => {
    expect(nodes([p(t('first line\nsecond line'))])).toEqual([p(t('first line\nsecond line'))])
  })

  test('empty paragraphs at the end are not drawn; those inside are kept', () => {
    expect(nodes([p(t('a')), p(t('')), p(t('b')), p(t('')), p(t(' '))])).toEqual([
      p(t('a')),
      p(t('')),
      p(t('b')),
    ])
  })

  test('classic lists, nested, with task items', () => {
    const li = (text: string, extra: unknown[] = [], props: Record<string, unknown> = {}) => ({
      type: 'li',
      ...props,
      children: [{ type: 'lic', children: [t(text)] }, ...extra],
    })
    expect(
      nodes([
        { type: 'ul', children: [li('a', [{ type: 'ol', children: [li('a1')] }]), li('b')] },
        { type: 'taskList', children: [li('done', [], { checked: true }), li('todo')] },
      ]),
    ).toEqual([
      {
        type: 'ul',
        children: [
          {
            type: 'li',
            children: [
              { type: 'lic', children: [t('a')] },
              {
                type: 'ol',
                children: [{ type: 'li', children: [{ type: 'lic', children: [t('a1')] }] }],
              },
            ],
          },
          { type: 'li', children: [{ type: 'lic', children: [t('b')] }] },
        ],
      },
      {
        type: 'taskList',
        children: [
          { type: 'li', checked: true, children: [{ type: 'lic', children: [t('done')] }] },
          { type: 'li', checked: false, children: [{ type: 'lic', children: [t('todo')] }] },
        ],
      },
    ])
  })

  test('indent-style lists become classic lists', () => {
    const item = (text: string, listStyleType: string, indent: number, extra = {}) => ({
      type: 'p',
      listStyleType,
      indent,
      children: [t(text)],
      ...extra,
    })
    expect(
      nodes([
        item('one', 'disc', 1),
        item('one.a', 'decimal', 2),
        item('two', 'disc', 1),
        item('task', 'todo', 1, { checked: true }),
        p(t('after')),
      ]),
    ).toEqual([
      {
        type: 'ul',
        children: [
          {
            type: 'li',
            children: [
              { type: 'lic', children: [t('one')] },
              {
                type: 'ol',
                children: [{ type: 'li', children: [{ type: 'lic', children: [t('one.a')] }] }],
              },
            ],
          },
          { type: 'li', children: [{ type: 'lic', children: [t('two')] }] },
        ],
      },
      {
        type: 'taskList',
        children: [
          { type: 'li', checked: true, children: [{ type: 'lic', children: [t('task')] }] },
        ],
      },
      p(t('after')),
    ])
  })

  test('a listStyleType outside the list is a plain paragraph, so it never reaches a style', () => {
    expect(
      nodes([{ type: 'p', listStyleType: 'disc;background:url(//x.test)', children: [t('x')] }]),
    ).toEqual([p(t('x'))])
  })

  test('a code block keeps a language the picker offers', () => {
    expect(
      nodes([
        {
          type: 'code_block',
          lang: 'haskell',
          children: [
            { type: 'code_line', children: [t('main = ')] },
            { type: 'code_line', children: [t('  print 1', { bold: true })] },
          ],
        },
      ]),
    ).toEqual([
      {
        type: 'code_block',
        lang: 'haskell',
        children: [
          { type: 'code_line', children: [t('main = ')] },
          { type: 'code_line', children: [t('  print 1')] },
        ],
      },
    ])
  })

  test.each(['auto', 'plaintext', 'brainfuck', 42, undefined])(
    'a code block with lang %j is drawn without colours',
    (lang) => {
      const [block] = nodes([
        { type: 'code_block', lang, children: [{ type: 'code_line', children: [t('x')] }] },
      ])
      expect(block).toEqual({
        type: 'code_block',
        children: [{ type: 'code_line', children: [t('x')] }],
      })
    },
  )

  test('equations are kept with their source', () => {
    expect(
      nodes([
        { type: 'equation', texExpression: 'a^2', children: [t('')] },
        p(t('see '), { type: 'inline_equation', texExpression: 'b', children: [t('')] }, t('.')),
      ]),
    ).toEqual([
      { type: 'equation', texExpression: 'a^2', children: [t('')] },
      p(t('see '), { type: 'inline_equation', texExpression: 'b', children: [t('')] }, t('.')),
    ])
  })

  test('an equation without a string source is an empty equation, not a crash', () => {
    expect(nodes([{ type: 'equation', children: [t('')] }])).toEqual([
      { type: 'equation', texExpression: '', children: [t('')] },
    ])
  })
})

describe('links', () => {
  const link = (url: unknown) => [
    p(t('go '), { type: 'a', url, target: '_self', children: [t('here')] }),
  ]

  test('an https link keeps only its address and text', () => {
    expect(nodes(link('https://example.test/a?b=c'))).toEqual([
      p(t('go '), { type: 'a', url: 'https://example.test/a?b=c', children: [t('here')] }),
    ])
  })

  test('a mailto link is kept', () => {
    expect(nodes(link('mailto:ada@example.test'))[0]).toMatchObject({
      children: [t('go '), { type: 'a', url: 'mailto:ada@example.test' }],
    })
  })

  test.each([
    ['a javascript: link', 'javascript:alert(1)'],
    ['a javascript: link in capitals with spaces', ' JavaScript:alert(1)'],
    ['a data: link', 'data:text/html,<script>alert(1)</script>'],
    ['a vbscript: link', 'vbscript:msgbox(1)'],
    ['a protocol-relative link', '//evil.example.test/x'],
    ['a relative link', '/settings'],
    ['a fragment', '#top'],
    ['a tel: link', 'tel:123'],
    ['a non-string url', { href: 'https://x.test' }],
    ['a missing url', undefined],
    ['an address over 2,048 characters', `https://x.test/${'a'.repeat(2_048)}`],
  ])('%s becomes its text', (_name, url) => {
    expect(nodes(link(url))).toEqual([p(t('go '), t('here'))])
  })

  test('a link with no text is left out', () => {
    expect(nodes([p({ type: 'a', url: 'https://x.test', children: [t('')] })])).toEqual([])
  })
})

describe('images', () => {
  const images = new Map([[ASSET, SOURCE]])

  test('an image is drawn from the post assets by its asset id; its url is ignored', () => {
    expect(
      nodes(
        [
          {
            type: 'img',
            assetId: ASSET,
            url: 'https://evil.example.test/x.png',
            children: [t('')],
          },
        ],
        images,
      ),
    ).toEqual([{ type: 'img', images: [{ status: 'ready', ...SOURCE }], children: [t('')] }])
  })

  test.each([
    ['a blob: url and no asset id', { url: 'blob:https://app/x' }],
    ['an external url and no asset id', { url: 'https://evil.example.test/x.png' }],
    ['an asset id that is not this post', { assetId: OTHER_ASSET }],
    ['a non-string asset id', { assetId: 7 }],
  ])('%s is the missing image', (_name, props) => {
    expect(nodes([{ type: 'img', ...props, children: [t('')] }], images)).toEqual([
      { type: 'img', images: [{ status: 'missing' }], children: [t('')] },
    ])
  })

  test('adjacent images form one run; anything between them splits it', () => {
    const img = { type: 'img', assetId: ASSET, children: [t('')] }
    const result = nodes([img, img, img, p(t('between')), img], images)
    expect(result.map((node) => (node.type === 'img' ? node.images.length : node.type))).toEqual([
      3,
      'p',
      1,
    ])
  })
})

describe('suggestions and comments', () => {
  test('suggestions are accepted: a removal is dropped, an insertion is plain text', () => {
    expect(
      nodes([
        p(
          t('kept '),
          t('removed', {
            suggestion: true,
            suggestion_abc: { id: 'abc', type: 'remove', userId: 'u' },
          }),
          t('inserted', {
            suggestion: true,
            suggestion_def: { id: 'def', type: 'insert', userId: 'u' },
          }),
        ),
        { type: 'p', suggestion: { id: 'g', type: 'remove' }, children: [t('removed block')] },
        { type: 'p', suggestion: { id: 'h', type: 'insert' }, children: [t('inserted block')] },
      ]),
    ).toEqual([p(t('kept '), t('inserted')), p(t('inserted block'))])
  })

  test('comment marks are dropped and leave plain text', () => {
    expect(nodes([p(t('noted', { comment: true, comment_x: true }))])).toEqual([p(t('noted'))])
  })
})

describe('types this code does not know', () => {
  test('a date is fixed text in UTC', () => {
    expect(
      nodes([
        p(t('on '), { type: 'date', date: '2026-12-17T23:30:00.000Z', children: [t('')] }, t(' ')),
      ]),
    ).toEqual([p(t('on '), t('Dec 17, 2026'), t(' '))])
  })

  test('a date that does not parse is left out', () => {
    expect(nodes([p(t('on '), { type: 'date', date: 'soon', children: [t('')] })])).toEqual([
      p(t('on ')),
    ])
  })

  test('an unknown inline is its text', () => {
    expect(nodes([p({ type: 'mention', value: 'ada', children: [t('@ada')] }, t('!'))])).toEqual([
      p(t('@ada'), t('!')),
    ])
  })

  test('an unknown block of blocks is unwrapped; one of text is a paragraph; an empty one is left out', () => {
    expect(
      nodes([
        {
          type: 'column_group',
          children: [{ type: 'column', width: '50%', children: [p(t('left'))] }],
        },
        { type: 'callout', icon: 'x', variant: 'info', children: [t('note')] },
        { type: 'toc', children: [t('')] },
        { type: 'media_embed', url: 'https://x.test', children: [t('')] },
        {
          type: 'table',
          children: [{ type: 'tr', children: [{ type: 'td', children: [p(t('cell'))] }] }],
        },
      ]),
    ).toEqual([p(t('left')), p(t('note')), p(t('cell'))])
  })
})

describe('nothing else passes', () => {
  test('unknown props never pass, at any level', () => {
    const evil = {
      id: 'x',
      style: { color: 'red' },
      attributes: { onclick: 'alert(1)' },
      className: 'x',
      target: '_self',
      onClick: 'x',
      'data-x': 'y',
    }
    const result = nodes([
      { type: 'p', ...evil, children: [{ text: 'a', ...evil }] },
      { type: 'blockquote', ...evil, children: [{ type: 'p', ...evil, children: [t('b')] }] },
      {
        type: 'code_block',
        ...evil,
        children: [{ type: 'code_line', ...evil, children: [t('c')] }],
      },
      {
        type: 'ul',
        ...evil,
        children: [
          { type: 'li', ...evil, children: [{ type: 'lic', ...evil, children: [t('d')] }] },
        ],
      },
      { type: 'equation', texExpression: 'x', ...evil, children: [t('')] },
      { type: 'hr', ...evil, children: [t('')] },
    ])
    const allowed = new Set(['type', 'children', 'text', 'texExpression'])
    expect([...keysOf(result)].filter((key) => !allowed.has(key))).toEqual([])
  })
})

describe('malformed nodes', () => {
  test.each([
    ['a null child', [null, p(t('ok'))], [p(t('ok'))]],
    ['a number child', [7, p(t('ok'))], [p(t('ok'))]],
    ['an array child', [[p(t('x'))], p(t('ok'))], [p(t('ok'))]],
    ['an element without children', [{ type: 'p' }, p(t('end'))], [p(t('')), p(t('end'))]],
    [
      'an element with empty children',
      [{ type: 'h2', children: [] }],
      [{ type: 'h2', children: [t('')] }],
    ],
    [
      'children that is not an array',
      [{ type: 'p', children: 'text' }, p(t('end'))],
      [p(t('')), p(t('end'))],
    ],
    ['a leaf whose text is not a string', [p({ text: 5 }, t('ok'))], [p(t('ok'))]],
    ['a node without a type holding blocks', [{ children: [p(t('in'))] }], [p(t('in'))]],
    ['a loose leaf at the top', [t('loose')], [p(t('loose'))]],
    [
      'an inline at the top',
      [{ type: 'a', url: 'https://x.test', children: [t('l')] }],
      [p({ type: 'a', url: 'https://x.test/', children: [t('l')] })],
    ],
    ['an image inside a paragraph', [p(t('a'), { type: 'img', children: [t('')] })], [p(t('a'))]],
    ['a list with no items', [{ type: 'ul', children: [] }], []],
    [
      'a list item holding a list directly',
      [{ type: 'ul', children: [{ type: 'ol', children: [{ type: 'li', children: [t('x')] }] }] }],
      [
        {
          type: 'ul',
          children: [
            {
              type: 'li',
              children: [
                { type: 'lic', children: [t('')] },
                {
                  type: 'ol',
                  children: [{ type: 'li', children: [{ type: 'lic', children: [t('x')] }] }],
                },
              ],
            },
          ],
        },
      ],
    ],
  ] as const)('%s is repaired or dropped', (_name, body, expected) => {
    expect(nodes(body)).toEqual(expected)
  })
})

describe('budgets', () => {
  function nest(depth: number): unknown {
    let node: unknown = p(t('deep'))
    for (let i = 0; i < depth; i++) node = { type: 'blockquote', children: [node] }
    return node
  }

  test(`content deeper than ${READABLE_MAX_DEPTH} levels is shown as its text`, () => {
    const result = nodes([nest(READABLE_MAX_DEPTH + 10)])
    expect(JSON.stringify(result)).toContain('deep')
    let depth = 0
    let node: unknown = result[0]
    while (typeof node === 'object' && node !== null && 'children' in node) {
      depth++
      node = (node as { children: unknown[] }).children[0]
    }
    expect(depth).toBeLessThanOrEqual(READABLE_MAX_DEPTH + 2)
  })

  test('100,000 levels of nesting do not overflow the stack', () => {
    expect(() => readableBody([nest(100_000)], 1, NO_IMAGES)).not.toThrow()
  })

  test('more than 20,000 nodes is cut and marked truncated', () => {
    expect(READABLE_MAX_NODES).toBe(20_000)
    // 15,000 paragraphs of one leaf are 30,000 nodes: the first 10,000 paragraphs are read.
    const body = Array.from({ length: 15_000 }, () => p(t('x')))
    const result = read(body)
    expect(result.truncated).toBe(true)
    expect(result.nodes).toHaveLength(10_000)
  })

  test('a body under the node budget is not truncated', () => {
    expect(read([p(t('x'))]).truncated).toBe(false)
  })

  test(`equations after ${EQUATION_MAX_COUNT} are shown as their source`, () => {
    const body = Array.from({ length: EQUATION_MAX_COUNT + 2 }, (_, i) => ({
      type: 'equation',
      texExpression: `x_${i}`,
      children: [t('')],
    }))
    const result = nodes(body)
    expect(result.filter((node) => node.type === 'equation')).toHaveLength(EQUATION_MAX_COUNT)
    expect(result.at(-1)).toEqual(p(t(`x_${EQUATION_MAX_COUNT + 1}`, { code: true })))
  })

  test('an equation over its length is shown as its source', () => {
    const tex = 'x'.repeat(EQUATION_MAX_LENGTH + 1)
    expect(nodes([p({ type: 'inline_equation', texExpression: tex, children: [t('')] })])).toEqual([
      p(t(tex, { code: true })),
    ])
  })

  test('the post equation source budget is shared by all equations', () => {
    const tex = 'y'.repeat(EQUATION_MAX_LENGTH)
    const body = Array.from({ length: 13 }, () => ({
      type: 'equation',
      texExpression: tex,
      children: [t('')],
    }))
    // 12 × 4,000 = 48,000 fits in 50,000; the 13th would pass it.
    const result = nodes(body)
    expect(result.filter((node) => node.type === 'equation')).toHaveLength(12)
  })

  const code = (chars: number, lang = 'typescript'): unknown => ({
    type: 'code_block',
    lang,
    children: [{ type: 'code_line', children: [t('x'.repeat(chars))] }],
  })
  const langOf = (block: ReadableBlock | undefined) =>
    block?.type === 'code_block' ? block.lang : 'not code'

  test('a code block over its size is drawn without colours', () => {
    expect(langOf(nodes([code(CODE_HIGHLIGHT_MAX_BLOCK + 1)])[0])).toBeUndefined()
    expect(langOf(nodes([code(CODE_HIGHLIGHT_MAX_BLOCK)])[0])).toBe('typescript')
  })

  test('coloured code stops at the post budget', () => {
    const count = Math.floor(CODE_HIGHLIGHT_MAX_POST / CODE_HIGHLIGHT_MAX_BLOCK) + 1
    const result = nodes(Array.from({ length: count }, () => code(CODE_HIGHLIGHT_MAX_BLOCK)))
    expect(result.map(langOf)).toEqual([
      ...Array.from({ length: count - 1 }, () => 'typescript'),
      undefined,
    ])
  })
})
