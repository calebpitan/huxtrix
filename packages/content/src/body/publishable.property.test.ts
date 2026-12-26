import { describe, expect, test } from 'vitest'

import { PUBLISH_MAX_DEPTH } from './limits'
import { readableUrl } from './link'
import { checkPublishableBody } from './publishable'
import { readableBody } from './readable'
import type {
  ReadableBlock,
  ReadableImageSource,
  ReadableInline,
  ReadableList,
  ReadableListItem,
} from './types'
import { READABLE_MARKS } from './types'

// The property: any body publish accepts, the reader draws whole and as itself. Bodies are built
// from the body table only (`./schema`), seeded, and each is first checked to be accepted, so the
// generator cannot drift from the table without failing here. The reader's one rewrite is a run of
// adjacent images, drawn as one gallery.

const SEED = 78_2026
const CASES = 200
/** Bodies per test: reducing and comparing costs about 1 ms a body here. */
const BATCH = 25

const ASSETS = [
  '01JFZ3Q8V4K2M5N7P9R1S3T5V7',
  '01JFZ3Q8V4K2M5N7P9R1S3T5V8',
  '01JFZ3Q8V4K2M5N7P9R1S3T5V9',
]
const IMAGES = new Map<string, ReadableImageSource>(
  ASSETS.map((id) => [
    id,
    { url: `https://images.example.test/${id}.jpg`, width: 4, height: 3, animated: false },
  ]),
)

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
type Node = Record<string, unknown>
const pick = <T>(rand: Rand, items: readonly T[]): T =>
  items[Math.floor(rand() * items.length)] as T
const upTo = (rand: Rand, n: number) => 1 + Math.floor(rand() * n)
const WORDS = ['alpha', 'beta', ' ', 'γάμμα', '中文', '👨‍👩‍👧‍👦', 'x\ny', '  spaced  ', '']
const URLS = [
  'https://example.test/a',
  'http://example.test',
  'mailto:ada@example.test',
  'https://x.test/?q=1#h',
]
const LANGS = ['typescript', 'python', 'not-a-language', undefined]

class Maker {
  constructor(private readonly rand: Rand) {}

  #id(node: Node): Node {
    return this.rand() < 0.5 ? { ...node, id: `n${Math.floor(this.rand() * 1e6)}` } : node
  }

  leaf(): Node {
    const leaf: Node = { text: pick(this.rand, WORDS) }
    for (const mark of READABLE_MARKS) if (this.rand() < 0.12) leaf[mark] = true
    return leaf
  }

  inlines(): Node[] {
    return Array.from({ length: upTo(this.rand, 4) }, () => {
      const roll = this.rand()
      if (roll < 0.15) {
        return this.#id({
          type: 'a',
          url: pick(this.rand, URLS),
          // Kept and not drawn: the reader's link is the same with or without it.
          ...(this.rand() < 0.3 ? { target: '_blank' } : {}),
          children: [{ ...this.leaf(), text: 'link' }],
        })
      }
      if (roll < 0.22) {
        return this.#id({ type: 'inline_equation', texExpression: 'x^2', children: [{ text: '' }] })
      }
      return this.leaf()
    })
  }

  block(depth: number): Node {
    const deep = depth >= PUBLISH_MAX_DEPTH - 4
    const roll = Math.floor(this.rand() * (deep ? 6 : 9))
    switch (roll) {
      case 0:
        return this.#id({ type: 'p', children: this.inlines() })
      case 1:
        return this.#id({ type: pick(this.rand, ['h1', 'h2', 'h3']), children: this.inlines() })
      case 2:
        return this.#id({ type: 'hr', children: [{ text: '' }] })
      case 3:
        return this.#id({ type: 'img', assetId: pick(this.rand, ASSETS), children: [{ text: '' }] })
      case 4: {
        const lang = pick(this.rand, LANGS)
        return this.#id({
          type: 'code_block',
          ...(lang ? { lang } : {}),
          children: Array.from({ length: upTo(this.rand, 3) }, () => ({
            type: 'code_line',
            children: [{ text: pick(this.rand, ['const x = 1', '', '  indented']) }],
          })),
        })
      }
      case 5:
        return this.#id({
          type: 'equation',
          texExpression: pick(this.rand, ['', 'a+b', '\\frac{1}{2}']),
          children: [{ text: '' }],
        })
      case 6:
        return this.#id({
          type: 'blockquote',
          children: Array.from({ length: upTo(this.rand, 2) }, () => this.block(depth + 1)),
        })
      default:
        return this.list(depth)
    }
  }

  list(depth: number): Node {
    const type = pick(this.rand, ['ul', 'ol', 'taskList'] as const)
    return this.#id({
      type,
      children: Array.from({ length: upTo(this.rand, 3) }, () => {
        const children: Node[] = [{ type: 'lic', children: this.inlines() }]
        if (depth < PUBLISH_MAX_DEPTH - 6 && this.rand() < 0.3) children.push(this.list(depth + 2))
        const item: Node = { type: 'li', children }
        if (type === 'taskList' && this.rand() < 0.7) item.checked = this.rand() < 0.5
        return this.#id(item)
      }),
    })
  }

  body(): Node[] {
    return Array.from({ length: upTo(this.rand, 6) }, () => this.block(1))
  }
}

const GENERATED: Node[][] = (() => {
  const maker = new Maker(random(SEED))
  return Array.from({ length: CASES }, () => maker.body())
})()

const marksOf = (leaf: Node) =>
  Object.fromEntries(
    READABLE_MARKS.filter((mark) => leaf[mark] === true).map((mark) => [mark, true]),
  )

/** What the reader must draw for one stored line of inlines. */
function expectedInlines(children: Node[]): ReadableInline[] {
  return children.map((child): ReadableInline => {
    if (child.type === 'a') {
      const texts = (child.children as Node[]).map((leaf) => ({
        text: leaf.text as string,
        ...marksOf(leaf),
      }))
      return { type: 'a', url: readableUrl(child.url) ?? '', children: texts }
    }
    if (child.type === 'inline_equation') {
      return {
        type: 'inline_equation',
        texExpression: child.texExpression as string,
        children: [{ text: '' }],
      }
    }
    return { text: child.text as string, ...marksOf(child) }
  })
}

function expectedList(node: Node): ReadableList {
  const type = node.type as ReadableList['type']
  return {
    type,
    children: (node.children as Node[]).map((item): ReadableListItem => {
      const li: ReadableListItem = {
        type: 'li',
        children: (item.children as Node[]).map((child) =>
          child.type === 'lic'
            ? { type: 'lic', children: expectedInlines(child.children as Node[]) }
            : expectedList(child),
        ),
      }
      if (type === 'taskList') li.checked = item.checked === true
      return li
    }),
  }
}

/** What the reader must draw for a run of stored blocks: each as itself, adjacent images as one. */
function expectedBlocks(blocks: Node[]): ReadableBlock[] {
  const out: ReadableBlock[] = []
  for (const block of blocks) {
    const type = block.type as string
    if (type === 'img') {
      const source = IMAGES.get(block.assetId as string)
      const ref = source ? { status: 'ready' as const, ...source } : { status: 'missing' as const }
      const last = out[out.length - 1]
      if (last?.type === 'img') last.images.push(ref)
      else out.push({ type: 'img', images: [ref], children: [{ text: '' }] })
      continue
    }
    switch (type) {
      case 'p':
      case 'h1':
      case 'h2':
      case 'h3':
        out.push({ type, children: expectedInlines(block.children as Node[]) })
        break
      case 'hr':
        out.push({ type: 'hr', children: [{ text: '' }] })
        break
      case 'blockquote':
        out.push({ type: 'blockquote', children: expectedBlocks(block.children as Node[]) })
        break
      case 'equation':
        out.push({
          type: 'equation',
          texExpression: block.texExpression as string,
          children: [{ text: '' }],
        })
        break
      case 'code_block':
        out.push({
          type: 'code_block',
          ...(block.lang === 'typescript' || block.lang === 'python' ? { lang: block.lang } : {}),
          children: (block.children as Node[]).map((line) => ({
            type: 'code_line',
            children: [{ text: ((line.children as Node[])[0]?.text as string) ?? '' }],
          })),
        })
        break
      default:
        out.push(expectedList(block))
    }
  }
  return out
}

/** The reader drops empty paragraphs at the end of a body; nothing else is left out. */
function withoutTrailingEmpty(blocks: ReadableBlock[]): ReadableBlock[] {
  const out = [...blocks]
  const isEmpty = (block: ReadableBlock | undefined) =>
    block?.type === 'p' &&
    block.children.every((child) => !('type' in child) && child.text.trim() === '')
  while (out.length > 0 && isEmpty(out[out.length - 1])) out.pop()
  return out
}

const BATCHES = Array.from({ length: Math.ceil(CASES / BATCH) }, (_, index) => {
  const start = index * BATCH
  return [start, Math.min(start + BATCH, CASES) - 1] as const
})

describe(`any body publish accepts is drawn whole and as itself (seed ${SEED})`, () => {
  test.each(BATCHES)(`generated bodies %i to %i of ${CASES}`, (first, last) => {
    for (let i = first; i <= last; i++) {
      const body = GENERATED[i] ?? []
      const label = `case ${i}; seed ${SEED}`
      const { problems } = checkPublishableBody(body, 1, { kind: 'article', hasMedia: false })
      // Every generated body is accepted, unless the reader would show nothing of it.
      expect(
        problems.filter((problem) => problem.reason !== 'body-empty'),
        label,
      ).toEqual([])
      if (problems.length > 0) continue

      const read = readableBody(body, 1, IMAGES)
      expect(read.status, label).toBe('ok')
      if (read.status !== 'ok') continue
      expect(read.truncated, label).toBe(false)
      expect(read.nodes, label).toEqual(withoutTrailingEmpty(expectedBlocks(body)))
    }
  })
})

describe('the deepest body publish accepts is still drawn as itself', () => {
  const accepted = (body: Node[]) =>
    checkPublishableBody(body, 1, { kind: 'article', hasMedia: false }).problems

  test('quotes', () => {
    let node: Node = {
      type: 'p',
      children: [
        { text: 'deep', bold: true },
        { type: 'a', url: URLS[0], children: [{ text: 'link' }] },
      ],
    }
    // The paragraph is one level, its link another; each quote adds one.
    for (let depth = 2; depth <= PUBLISH_MAX_DEPTH - 1; depth++) {
      node = { type: 'blockquote', children: [node] }
    }
    const body = [node]
    expect(accepted(body)).toEqual([])
    expect(readableBody(body, 1, IMAGES)).toEqual({
      status: 'ok',
      nodes: expectedBlocks(body),
      truncated: false,
    })
  })

  test('lists', () => {
    // Each step is a list and its item; the line sits one level below the item.
    let node: Node = {
      type: 'ul',
      children: [{ type: 'li', children: [{ type: 'lic', children: [{ text: 'leaf' }] }] }],
    }
    let depth = 3
    while (depth + 2 <= PUBLISH_MAX_DEPTH) {
      node = {
        type: 'ol',
        children: [{ type: 'li', children: [{ type: 'lic', children: [{ text: 'x' }] }, node] }],
      }
      depth += 2
    }
    const body = [node]
    expect(accepted(body)).toEqual([])
    expect(readableBody(body, 1, IMAGES)).toEqual({
      status: 'ok',
      nodes: expectedBlocks(body),
      truncated: false,
    })
  })
})
