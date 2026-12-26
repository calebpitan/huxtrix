import { render, screen, waitFor } from '@testing-library/react'

import { expect, test } from 'vitest'

import { CONFLICT_COPY } from '@/compositions/editor/draft-save-copy'

import { DraftBodyDiff } from './DraftBodyDiff'

const p = (text: string) => ({ type: 'p', children: [{ text }] })

async function compared() {
  return waitFor(() => {
    const found = document.querySelector('[data-component="body-diff"]')
    if (!found) throw new Error('Not compared yet')
    return found
  })
}

test('a whole block only on this device is inserted, one only in the saved copy removed', async () => {
  render(
    <DraftBodyDiff saved={[p('Shared'), p('Only saved')]} device={[p('Shared'), p('Only here')]} />,
  )
  const body = await compared()

  const inserted = [...body.querySelectorAll('ins')].map((element) => element.textContent)
  const removed = [...body.querySelectorAll('del')].map((element) => element.textContent)
  expect(inserted.join(' ')).toContain('here')
  expect(inserted.join(' ')).not.toContain('saved')
  expect(removed.join(' ')).toContain('saved')
  expect(removed.join(' ')).not.toContain('here')
})

test('a block added on this device is drawn inside an ins, with its side said first', async () => {
  render(<DraftBodyDiff saved={[p('Shared')]} device={[p('Shared'), p('A new block')]} />)
  const body = await compared()

  const block = [...body.querySelectorAll('ins')].find((element) =>
    (element.textContent ?? '').includes('A new block'),
  )
  expect(block?.textContent?.startsWith(CONFLICT_COPY.onlyDevice)).toBe(true)
  expect(
    [...body.querySelectorAll('del')].some((element) =>
      (element.textContent ?? '').includes('A new block'),
    ),
  ).toBe(false)
})

test('a comparison that fails shows that it cannot compare, with each side’s word count', async () => {
  const fails = () => {
    throw new Error('Cannot compare')
  }
  render(<DraftBodyDiff saved={[p('One two three')]} device={[p('Four five')]} compare={fails} />)

  expect(await screen.findByText(CONFLICT_COPY.cannotCompare)).toBeTruthy()
  expect(screen.getByText(CONFLICT_COPY.words(2))).toBeTruthy()
  expect(screen.getByText(CONFLICT_COPY.words(3))).toBeTruthy()
  expect(screen.queryByText(CONFLICT_COPY.sameBody)).toBeNull()
})

test('an empty line only on one side says it is one, not an empty mark', async () => {
  render(<DraftBodyDiff saved={[p('Shared')]} device={[p('Shared'), p('')]} />)
  const body = await compared()

  const added = [...body.querySelectorAll('ins')].map((element) => element.textContent)
  expect(added.join(' | ')).toContain(`${CONFLICT_COPY.onlyDevice}: ${CONFLICT_COPY.emptyBlock}`)
})

test.for([
  ['an image', { type: 'img', url: 'https://cdn.example/a.jpg', children: [{ text: '' }] }],
  ['a rule', { type: 'hr', children: [{ text: '' }] }],
  ['an equation', { type: 'equation', texExpression: 'x^2', children: [{ text: '' }] }],
] as const)(
  'k1: a block added that holds only %s does not say it is an empty line',
  async ([, block]) => {
    render(<DraftBodyDiff saved={[p('Shared')]} device={[p('Shared'), block]} />)
    const body = await compared()

    const added = [...body.querySelectorAll('ins')].map((element) => element.textContent)
    expect(added.length).toBeGreaterThan(0)
    expect(added.join(' | ')).not.toContain(CONFLICT_COPY.emptyBlock)
  },
)

test('400 paragraphs with one change show it, its neighbours, and two folded runs', async () => {
  const saved = Array.from({ length: 400 }, (_, i) => p(`Paragraph number ${i}.`))
  const device = saved.map((block, i) => (i === 200 ? p('Paragraph number 200, edited.') : block))
  const started = performance.now()
  render(<DraftBodyDiff saved={saved} device={device} />)
  const body = await compared()
  const elapsed = performance.now() - started

  const folds = [...body.querySelectorAll('[data-component="diff-unchanged"]')].map(
    (element) => element.textContent,
  )
  expect(folds).toEqual([CONFLICT_COPY.unchanged(199), CONFLICT_COPY.unchanged(198)])
  const text = body.textContent ?? ''
  expect(text).toContain('Paragraph number 199.')
  expect(text).toContain('Paragraph number 201.')
  expect(text).not.toContain('Paragraph number 198.')
  expect(text).toContain('edited')
  // Not a budget (this machine's speed varies): the figure is printed for the hand-in.
  process.stdout.write(`[M2] 400 paragraphs compared and drawn in ${Math.round(elapsed)} ms\n`)
})
