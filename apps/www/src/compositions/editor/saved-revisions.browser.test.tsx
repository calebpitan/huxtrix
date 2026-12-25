import { expect, test } from 'vitest'

import { SAVED_REVISIONS_KEY, getSavedRevisions } from './saved-revisions'

test('in the browser every caller gets the one record of the tab, mirrored to sessionStorage', () => {
  const first = getSavedRevisions()
  expect(getSavedRevisions()).toBe(first)

  first.settle('draft-1', 4)
  expect(getSavedRevisions().get('draft-1')?.revision).toBe(4)
  expect(window.sessionStorage.getItem(SAVED_REVISIONS_KEY)).toBe('[["draft-1",4,0]]')
})
