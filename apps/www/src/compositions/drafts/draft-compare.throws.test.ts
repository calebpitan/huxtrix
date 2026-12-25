// A comparison that throws (a body `@platejs/diff` cannot walk) is one the dialog cannot show.
import { expect, test, vi } from 'vitest'

import { compareBodies } from './draft-compare'

vi.mock('@platejs/diff', () => ({
  computeDiff: () => {
    throw new Error('Cannot compare these nodes')
  },
}))

test('a comparison that throws answers unavailable, and throws nothing', () => {
  const p = (text: string) => ({ type: 'p', children: [{ text }] })

  expect(compareBodies([p('Saved')], [p('Here')])).toEqual({ kind: 'unavailable' })
})
