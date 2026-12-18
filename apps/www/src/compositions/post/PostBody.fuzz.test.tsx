import { READABLE_MARKS, type ReadableImageSource, readableBody } from '@hux/content'

import { renderToString } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { PostBody } from './PostBody'

// The reader is server code; these tests draw it in a plain environment.
vi.mock('server-only', () => ({}))
vi.mock('./katex-styles', () => ({}))

// Near-valid bodies: the node types the editors really write, each with one field broken (the
// wrong type, missing, null, huge, or nested), plus a fixed list of the worst shapes. Every one
// must reduce and render without throwing. Seeded and deterministic: the seed is in the failure
// message; to try other bodies, change SEED here and run again.

const SEED = 772_026
const CASES = 200

const ASSET = '01JFZ3Q8V4K2M5N7P9R1S3T5V7'
const IMAGES = new Map<string, ReadableImageSource>([
  [ASSET, { url: 'https://images.example.test/i/a.jpg', width: 640, height: 480, animated: false }],
])

/** mulberry32: small, fast, and the same on every machine. */
function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let r = Math.imul(state ^ (state >>> 15), 1 | state)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4_294_967_296
  }
}

type Rand = () => number
const pick = <T,>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)]

const leaf = (text = 'text'): Record<string, unknown> => ({ text })

/** One valid node of each kind the editors write. */
const VALID: Array<() => Record<string, unknown>> = [
  () => ({ type: 'p', children: [leaf('para'), { text: 'bold', bold: true }] }),
  () => ({ type: 'h1', children: [leaf('heading')] }),
  () => ({ type: 'h4', children: [leaf('small heading')] }),
  () => ({ type: 'blockquote', children: [{ type: 'p', children: [leaf('quote')] }] }),
  () => ({ type: 'hr', children: [leaf('')] }),
  () => ({
    type: 'code_block',
    lang: 'typescript',
    children: [{ type: 'code_line', children: [leaf('const x = 1')] }],
  }),
  () => ({ type: 'equation', texExpression: 'x^2', children: [leaf('')] }),
  () => ({
    type: 'p',
    children: [leaf('a '), { type: 'inline_equation', texExpression: 'y', children: [leaf('')] }],
  }),
  () => ({
    type: 'p',
    children: [{ type: 'a', url: 'https://example.test', children: [leaf('link')] }],
  }),
  () => ({
    type: 'ul',
    children: [{ type: 'li', children: [{ type: 'lic', children: [leaf('item')] }] }],
  }),
  () => ({
    type: 'taskList',
    children: [
      { type: 'li', checked: true, children: [{ type: 'lic', children: [leaf('task')] }] },
    ],
  }),
  () => ({ type: 'p', listStyleType: 'decimal', indent: 2, children: [leaf('indented')] }),
  () => ({ type: 'img', assetId: ASSET, url: 'https://x.test/a.png', children: [leaf('')] }),
  () => ({ type: 'date', date: '2026-12-17T00:00:00.000Z', children: [leaf('')] }),
  () => ({ type: 'callout', children: [leaf('callout')] }),
]

/** What a broken field becomes. */
const BROKEN: Array<(rand: Rand) => unknown> = [
  () => undefined,
  () => null,
  () => 42,
  () => true,
  () => 'a string',
  () => [],
  () => ({}),
  () => [null, 7, 'x'],
  // Just over one code block's highlight budget, the largest size that changes what is drawn.
  () => 'x'.repeat(20_001),
  (rand) => nested(rand, 40),
  () => ({ type: 'p', children: [{ type: 'p', children: 'not an array' }] }),
]

function nested(rand: Rand, depth: number): unknown {
  let node: unknown = leaf('deep')
  for (let i = 0; i < depth; i++)
    node = { type: pick(rand, ['p', 'blockquote', 'ul', 'li', 'a']), children: [node] }
  return node
}

/** A valid node with one field replaced, at the top or one level down. */
function brokenNode(rand: Rand): unknown {
  const node = pick(rand, VALID)()
  const target =
    rand() < 0.5 || !Array.isArray(node.children) || node.children.length === 0
      ? node
      : (node.children[0] as Record<string, unknown>)
  const keys = [...Object.keys(target), 'type', 'children', 'text', 'url', 'lang', 'checked']
  target[pick(rand, keys)] = pick(rand, BROKEN)(rand)
  return node
}

function body(rand: Rand): unknown[] {
  return Array.from({ length: 1 + Math.floor(rand() * 6) }, () => brokenNode(rand))
}

function listInList(levels: number): unknown {
  let node: unknown = { type: 'li', children: [{ type: 'lic', children: [{ text: 'x' }] }] }
  for (let i = 0; i < levels; i++) node = { type: 'ul', children: [node] }
  return node
}

function linkInLink(levels: number): unknown {
  let node: unknown = { text: 'x' }
  for (let i = 0; i < levels; i++) node = { type: 'a', url: 'https://x.test', children: [node] }
  return node
}

/** Shapes chosen by hand because they are the worst a renderer meets. */
const WORST: Array<[string, unknown]> = [
  ['a body of nulls', [null, null]],
  ['an element whose children is a string', [{ type: 'p', children: 'x' }]],
  ['a leaf with an element type', [{ type: 'p', children: [{ type: 'a', text: 'x' }] }]],
  [
    'a link holding a list',
    [
      {
        type: 'p',
        children: [{ type: 'a', url: 'https://x.test', children: [{ type: 'ul', children: [] }] }],
      },
    ],
  ],
  [
    'a list holding a code block',
    [{ type: 'ul', children: [{ type: 'code_block', children: [] }] }],
  ],
  [
    'a code line holding an image',
    [{ type: 'code_block', children: [{ type: 'img', assetId: ASSET }] }],
  ],
  ['an image holding text', [{ type: 'img', assetId: ASSET, children: [{ text: 'hidden' }] }]],
  ['a cycle-free 5,000-deep nest', [nested(random(1), 5_000)]],
  ['a list straight inside a list, 3,000 deep', [listInList(3_000)]],
  ['a link inside a link, 3,000 deep', [{ type: 'p', children: [linkInLink(3_000)] }]],
  ['a lone surrogate', [{ type: 'p', children: [{ text: '\uD800 \uDFFF' }] }]],
  ['a NUL in text', [{ type: 'p', children: [{ text: 'a\u0000b' }] }]],
  [
    'a __proto__ key',
    [
      JSON.parse(
        '{"type":"p","__proto__":{"bold":true},"children":[{"text":"x","__proto__":{"code":true}}]}',
      ),
    ],
  ],
  ['a constructor type', [{ type: 'constructor', children: [{ text: 'x' }] }]],
  ['a toString type', [{ type: 'toString', children: [{ text: 'x' }] }]],
  [
    'a listStyleType of __proto__',
    [{ type: 'p', listStyleType: '__proto__', children: [{ text: 'x' }] }],
  ],
  [
    'an empty text everywhere',
    [
      { type: 'h2', children: [] },
      { type: 'blockquote', children: [] },
      { type: 'ul', children: [{ type: 'li', children: [] }] },
    ],
  ],
  [
    'an equation of only spaces',
    [{ type: 'equation', texExpression: '   ', children: [{ text: '' }] }],
  ],
]

const CHILDREN = ['type', 'children']
/** Every key a reduced object of each type may hold (`types.ts`); a leaf holds text and marks. */
const KEYS: Record<string, readonly string[]> = {
  leaf: ['text', ...READABLE_MARKS],
  a: [...CHILDREN, 'url'],
  inline_equation: [...CHILDREN, 'texExpression'],
  equation: [...CHILDREN, 'texExpression'],
  p: CHILDREN,
  h1: CHILDREN,
  h2: CHILDREN,
  h3: CHILDREN,
  blockquote: CHILDREN,
  hr: CHILDREN,
  code_line: CHILDREN,
  code_block: [...CHILDREN, 'lang'],
  lic: CHILDREN,
  li: [...CHILDREN, 'checked'],
  ul: CHILDREN,
  ol: CHILDREN,
  taskList: CHILDREN,
  img: [...CHILDREN, 'images'],
  ready: ['status', 'url', 'width', 'height', 'animated'],
  missing: ['status'],
}

/**
 * The keys an object of the reduced body holds that its type does not: none, since the reducer
 * builds every object afresh (the output schema passes `body` through unstripped). Iterative.
 */
function strayKeys(nodes: unknown): string[] {
  const stray: string[] = []
  const stack: unknown[] = [nodes]
  while (stack.length > 0) {
    const value = stack.pop()
    if (Array.isArray(value)) {
      stack.push(...(value as unknown[]))
      continue
    }
    if (typeof value !== 'object' || value === null) continue
    const record = value as Record<string, unknown>
    const kind =
      'text' in record
        ? 'leaf'
        : typeof record.status === 'string'
          ? record.status
          : String(record.type)
    const allowed = Object.hasOwn(KEYS, kind) ? KEYS[kind] : undefined
    for (const key of Reflect.ownKeys(record)) {
      if (!allowed?.includes(String(key))) stray.push(`${kind}.${String(key)}`)
    }
    if (Object.getPrototypeOf(record) !== Object.prototype) stray.push(`${kind}.[[Prototype]]`)
    if (Array.isArray(record.children)) stack.push(record.children)
    if (Array.isArray(record.images)) stack.push(record.images)
  }
  return stray
}

function readAndDraw(value: unknown) {
  const reduced = readableBody(value, 1, IMAGES)
  if (reduced.status === 'ok') expect(strayKeys(reduced.nodes)).toEqual([])
  renderToString(<PostBody body={reduced} />)
}

/**
 * Every generated body, made in one pass from the seed when the file loads, so a batch run alone
 * or in another order draws the same bodies as a full run. Making them is cheap; reducing and
 * drawing them is the cost, and that is split over the batches.
 */
const GENERATED: unknown[] = (() => {
  const rand = random(SEED)
  return Array.from({ length: CASES }, () => body(rand))
})()

/**
 * Bodies drawn in one test. A body costs about 2.4 ms here and the CI runner is about 13 times
 * slower, so a batch stays near 50 ms here and well under a second there.
 */
const BATCH = 20

const BATCHES = Array.from({ length: Math.ceil(CASES / BATCH) }, (_, index) => {
  const start = index * BATCH
  return [start, Math.min(start + BATCH, CASES) - 1] as const
})

describe(`reduce and render near-valid bodies (seed ${SEED})`, () => {
  test.each(BATCHES)(`generated bodies %i to %i of ${CASES} never throw`, (first, last) => {
    for (let i = first; i <= last; i++) {
      try {
        readAndDraw(GENERATED[i])
      } catch (error) {
        throw new Error(`case ${i} failed; seed ${SEED}: ${String(error)}`, {
          cause: error,
        })
      }
    }
  })

  test.each(WORST)('%s never throws, and holds only the keys of its types', (_name, value) => {
    expect(() => {
      readAndDraw(value)
    }).not.toThrow()
  })
})
