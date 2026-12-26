import type { Descendant } from 'platejs'
import { describe, expect, test } from 'vitest'

import { NEW_DRAFT_FIELDS } from '@/compositions/editor/saved-fields'

import {
  type DiffMark,
  UNCHANGED_RUN,
  collapseUnchanged,
  compareBodies,
  differingFields,
  sideText,
} from './draft-compare'

type Node = Record<string, unknown>
const t = (text: string, marks: Node = {}): Node => ({ text, ...marks })
const p = (...children: (string | Node)[]): Node => ({
  type: 'p',
  children: children.map((child) => (typeof child === 'string' ? t(child) : child)),
})
const li = (text: string, extra: Node = {}): Node => ({
  type: 'li',
  ...extra,
  children: [{ type: 'lic', children: [t(text)] }],
})
const img = (assetId: string): Node => ({ type: 'img', assetId, children: [t('')] })
const link = (url: string, text: string): Node => ({ type: 'a', url, children: [t(text)] })
const equation = (tex: string): Node => ({
  type: 'equation',
  texExpression: tex,
  children: [t('')],
})
const inlineEquation = (tex: string): Node => ({
  type: 'inline_equation',
  texExpression: tex,
  children: [t('')],
})

/** The text of each top-level block, as stored. */
function blockTexts(nodes: readonly Node[]): string[] {
  const text = (node: unknown): string => {
    if (typeof node !== 'object' || node === null) return ''
    if ('text' in node && typeof node.text === 'string') return node.text
    const children = (node as { children?: unknown }).children
    return Array.isArray(children) ? children.map(text).join('') : ''
  }
  return nodes.map(text)
}

/** The leaves of a compared document, each as its text and the side it is on. */
function marks(nodes: readonly unknown[]): string[] {
  const out: string[] = []
  const walk = (node: unknown) => {
    if (typeof node !== 'object' || node === null) return
    const op = (node as DiffMark).diffOperation?.type
    if ('text' in node && typeof node.text === 'string') {
      if (op === 'insert') out.push(`+${node.text}`)
      else if (op === 'delete') out.push(`-${node.text}`)
      return
    }
    if (op === 'insert' || op === 'delete')
      out.push(`${op === 'insert' ? '+' : '-'}<${String((node as Node).type)}>`)
    const children = (node as { children?: unknown }).children
    if (Array.isArray(children)) children.forEach(walk)
  }
  nodes.forEach(walk)
  return out
}

function compared(saved: Node[], device: Node[]): Descendant[] {
  const result = compareBodies(saved, device)
  if (result.kind !== 'compared') throw new Error(`Not compared: ${result.kind}`)
  return result.nodes
}

/** The spike's cases (see the #72 plan): the saved copy, then this device. */
const CASES: Array<[string, Node[], Node[]]> = [
  ['words changed', [p('The quick brown fox.')], [p('The quick red fox jumps.')]],
  ['a paragraph replaced', [p('One.'), p('Two.')], [p('One.'), p('Three.')]],
  [
    'a heading',
    [{ type: 'h2', children: [t('Intro')] }],
    [{ type: 'h2', children: [t('Introduction')] }],
  ],
  ['a paragraph made a heading', [p('Intro')], [{ type: 'h2', children: [t('Intro')] }]],
  ['bold added', [p('Make this strong')], [p('Make this ', t('strong', { bold: true }))]],
  [
    'a list',
    [{ type: 'ul', children: [li('a'), li('b')] }],
    [{ type: 'ul', children: [li('a'), li('b2'), li('c')] }],
  ],
  [
    'a to-do checked',
    [{ type: 'taskList', children: [li('milk', { checked: false })] }],
    [{ type: 'taskList', children: [li('milk', { checked: true })] }],
  ],
  [
    'a code block',
    [
      {
        type: 'code_block',
        lang: 'js',
        children: [{ type: 'code_line', children: [t('const a = 1')] }],
      },
    ],
    [
      {
        type: 'code_block',
        lang: 'ts',
        children: [{ type: 'code_line', children: [t('const a = 2')] }],
      },
    ],
  ],
  [
    'a quote',
    [{ type: 'blockquote', children: [p('Said once.')] }],
    [{ type: 'blockquote', children: [p('Said twice.')] }],
  ],
  ['a divider', [p('A'), p('B')], [p('A'), { type: 'hr', children: [t('')] }, p('B')]],
  [
    'a link',
    [p('See ', link('https://a.example', 'this'), '.')],
    [p('See ', link('https://b.example', 'that'), '.')],
  ],
  [
    'a link’s address',
    [p('See ', link('https://a.example', 'this'), '.')],
    [p('See ', link('https://b.example', 'this'), '.')],
  ],
  ['an equation', [equation('E=mc^2')], [equation('E=mc^3')]],
  [
    'an inline equation',
    [p('Area ', inlineEquation('r^2'), ' here')],
    [p('Area ', inlineEquation('2r'), ' here')],
  ],
  ['an image swapped', [img('A')], [img('B')]],
  ['an image added', [p('Text')], [p('Text'), img('A')]],
  ['empty to text', [], [p('Hello')]],
]

describe('compareBodies', () => {
  test('the same bodies, or two empty ones, are the same', () => {
    expect(compareBodies([p('Same')], [p('Same')])).toEqual({ kind: 'same' })
    expect(compareBodies([], [p('')])).toEqual({ kind: 'same' })
  })

  test('node ids are not content: bodies that differ only by them have no marks', () => {
    const withId = (id: string, text: string) => ({ type: 'p', id, children: [{ text }] })
    const result = compareBodies([withId('a1', 'Same words')], [withId('b2', 'Same words')])

    expect(result.kind).toBe('compared')
    expect(JSON.stringify(result)).not.toContain('diffOperation')
  })

  test('a body that is not nodes cannot be compared', () => {
    expect(compareBodies(undefined, [p('A')])).toEqual({ kind: 'unavailable' })
    expect(compareBodies([p('A')], 'text')).toEqual({ kind: 'unavailable' })
  })

  test('changes are whole words', () => {
    expect(marks(compared([p('One.'), p('Two.')], [p('One.'), p('Three.')]))).toEqual([
      '-Two',
      '+Three',
    ])
    expect(marks(compared([p('The quick brown fox.')], [p('The quick red fox jumps.')]))).toEqual([
      '-brown fox',
      '+red fox jumps',
    ])
    expect(marks(compared([p('Said once.')], [p('Said twice.')]))).toEqual(['-once', '+twice'])
    expect(
      marks(
        compared(
          [{ type: 'h2', children: [t('Intro')] }],
          [{ type: 'h2', children: [t('Introduction')] }],
        ),
      ),
    ).toEqual(['-Intro', '+Introduction'])
  })

  test('a mark on shared text moved into a changed word stays with it', () => {
    const nodes = compared([p(t('Bo', { bold: true }), 'ld')], [p(t('Bo', { bold: true }), 'ok')])
    expect(nodes[0]).toMatchObject({
      children: [
        { text: 'Bo', bold: true, diffOperation: { type: 'delete' } },
        { text: 'ld', diffOperation: { type: 'delete' } },
        { text: 'Bo', bold: true, diffOperation: { type: 'insert' } },
        { text: 'ok', diffOperation: { type: 'insert' } },
      ],
    })
  })

  test.for(CASES)('%s: each side reads back exactly, block by block', ([, saved, device]) => {
    const nodes = compared(saved, device)
    expect(sideText(nodes, 'saved')).toEqual(blockTexts(saved))
    expect(sideText(nodes, 'device')).toEqual(blockTexts(device))
  })
})

// The property, on generated bodies: removing what is only on this device gives the saved copy's
// text, and removing what is only in the saved copy gives this device's, block by block.
const SEED = 72_2026
const SAMPLES = 150
const WORDS =
  'alpha beta gamma delta lorem ipsum dolor sit amet élan naïve café über 42 x-ray it’s'.split(' ')

function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}

function sample(next: () => number): [Node[], Node[]] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]
  const sentence = () => Array.from({ length: 2 + Math.floor(next() * 10) }, () => pick(WORDS))
  const leaves = (words: string[]): Node[] => {
    const out: Node[] = []
    words.forEach((word, index) => {
      const text = index === 0 ? word : ` ${word}`
      out.push(
        next() < 0.15
          ? t(text, { bold: true })
          : next() < 0.05
            ? link('https://x.example', text)
            : t(text),
      )
    })
    return out
  }
  const blocks = Array.from({ length: 1 + Math.floor(next() * 6) }, () => sentence())
  const saved = blocks.map((words) => ({
    type: next() < 0.2 ? 'h2' : 'p',
    children: leaves(words),
  }))
  const device: Node[] = []
  for (const words of blocks) {
    const roll = next()
    if (roll < 0.1) continue
    const edited = words.flatMap((word) => {
      const change = next()
      if (change < 0.1) return []
      if (change < 0.2) return [pick(WORDS)]
      if (change < 0.25) return [word, pick(WORDS)]
      if (change < 0.3) return [`${word.slice(0, 1)}${pick(WORDS)}`]
      return [word]
    })
    device.push({
      type: next() < 0.2 ? 'h2' : 'p',
      children: leaves(edited.length > 0 ? edited : ['x']),
    })
    if (roll > 0.9) device.push(p(...sentence().join(' ').split('|')))
  }
  return [saved, device]
}

test(`the property holds on ${SAMPLES} generated bodies`, () => {
  const next = random(SEED)
  for (let index = 0; index < SAMPLES; index++) {
    const [saved, device] = sample(next)
    const result = compareBodies(saved, device)
    if (result.kind === 'same') continue
    expect(result.kind).toBe('compared')
    if (result.kind !== 'compared') continue
    expect(sideText(result.nodes, 'saved')).toEqual(blockTexts(saved))
    expect(sideText(result.nodes, 'device')).toEqual(blockTexts(device))
  }
})

test('differingFields: only the fields that differ, in the saved fields’ order', () => {
  const { body: _, ...base } = NEW_DRAFT_FIELDS
  const saved = { ...base, title: 'A', tags: ['x'] }
  expect(differingFields({ ...saved }, saved)).toEqual([])
  expect(
    differingFields({ ...saved, tags: ['y'], title: 'B', rewardsEnabled: false }, saved),
  ).toEqual(['title', 'tags', 'rewardsEnabled'])
})

describe('collapseUnchanged (M2)', () => {
  const paragraphs = (count: number) => Array.from({ length: count }, (_, i) => p(`Paragraph ${i}`))
  const shape = (nodes: readonly unknown[]) =>
    nodes.map((node) => {
      const element = node as { type?: string; count?: number; children?: unknown[] }
      if (element.type === UNCHANGED_RUN) return `fold ${element.count}`
      return blockTexts([node as Node]).join('')
    })

  test('one changed block in the middle keeps one block on each side, and folds the rest', () => {
    const saved = paragraphs(10)
    const device = paragraphs(10)
    device[5] = p('Paragraph 5, edited')

    const nodes = collapseUnchanged(compared(saved, device))
    const drawn = shape(nodes)
    expect(drawn[0]).toBe('fold 4')
    expect(drawn.at(-1)).toBe('fold 3')
    expect(drawn.slice(1, -1).join(' | ')).toContain('Paragraph 4')
    expect(drawn.slice(1, -1).join(' | ')).toContain('Paragraph 6')
    expect(drawn.join(' | ')).not.toContain('Paragraph 3')
  })

  test('a run of one block is shown, not folded', () => {
    const saved = paragraphs(5)
    const device = paragraphs(5)
    device[1] = p('Paragraph 1, edited')
    device[3] = p('Paragraph 3, edited')

    expect(shape(collapseUnchanged(compared(saved, device))).join(' | ')).not.toContain('fold')
  })

  test('m3: a run of one unchanged block between two shown ones is kept, not folded', () => {
    const saved = paragraphs(5)
    const device = paragraphs(5)
    device[0] = p('Paragraph 0, edited')
    device[4] = p('Paragraph 4, edited')

    const drawn = shape(collapseUnchanged(compared(saved, device)))
    // Blocks 1 and 3 sit beside a change; block 2 alone is the run, and it is shown as it is.
    expect(drawn.join(' | ')).not.toContain('fold')
    expect(drawn).toContain('Paragraph 2')
  })

  test('nothing changed: nothing is folded', () => {
    const nodes = paragraphs(6) as unknown as Descendant[]
    expect(collapseUnchanged(nodes)).toBe(nodes)
  })

  test('compareBodies itself answers every block, so each side reads back whole', () => {
    const saved = paragraphs(10)
    const device = paragraphs(10)
    device[5] = p('Paragraph 5, edited')
    expect(compared(saved, device).length).toBeGreaterThanOrEqual(10)
  })
})
