import { expect, test } from 'vitest'

import { isReservedPath } from './reserved'

test.each(['bookmarks', 'Settings', 'REWARDS', 'notifications', 'api'])(
  '%s is reserved, in any case',
  (segment) => {
    expect(isReservedPath(segment)).toBe(true)
  },
)

test.each(['ada', 'bookmark', 'settings2', ''])('%j is not reserved', (segment) => {
  expect(isReservedPath(segment)).toBe(false)
})
