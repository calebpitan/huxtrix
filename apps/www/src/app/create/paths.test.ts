import { describe, expect, test } from 'vitest'

import { createPaths, createRouteOf } from './paths'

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

describe('createPaths', () => {
  test('the new draft is /create and /create/publish', () => {
    expect(createPaths(null)).toEqual({ edit: '/create', publish: '/create/publish' })
  })

  test('a stored draft is under its id, and each path reads back as its own step', () => {
    const paths = createPaths(id)
    expect(paths).toEqual({ edit: `/create/${id}`, publish: `/create/${id}/publish` })
    expect(createRouteOf(paths.edit)).toEqual({ step: 'edit', draftId: id })
    expect(createRouteOf(paths.publish)).toEqual({ step: 'publish', draftId: id })
  })
})
