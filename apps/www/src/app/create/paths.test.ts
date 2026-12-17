import { describe, expect, test } from 'vitest'

import { createRouteOf } from './paths'

const id = '01JF000000000000000000000A'

describe('createRouteOf', () => {
  test.for([
    ['/create', { step: 'edit', draftId: null }],
    ['/create/publish', { step: 'publish', draftId: null }],
    [`/create/${id}`, { step: 'edit', draftId: id }],
    [`/create/${id}/publish`, { step: 'publish', draftId: id }],
  ] as const)('%s', ([pathname, route]) => {
    expect(createRouteOf(pathname)).toEqual(route)
  })

  test.for(['/', '/created', '/create/a/b', `/create/${id}/publish/x`, '/ada/create'])(
    '%s is not a create route',
    (pathname) => {
      expect(createRouteOf(pathname)).toBeNull()
    },
  )
})
