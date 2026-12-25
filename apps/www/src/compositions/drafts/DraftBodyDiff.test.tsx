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
