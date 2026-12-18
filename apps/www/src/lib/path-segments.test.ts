import { describe, expect, test, vi } from 'vitest'

import { pathSegments } from './path-segments'

vi.mock('server-only', () => ({}))

describe('pathSegments splits, then decodes', () => {
  test.for([
    ['/ada/hello-world', ['ada', 'hello-world']],
    ['/%40ada/x', ['@ada', 'x']],
    ['/ada/a%2Fb', ['ada', 'a/b']],
    ['/ada/two%20words', ['ada', 'two words']],
    ['/ada/%E0%A4%A', ['ada', '']],
    ['/ada', ['ada']],
    ['', []],
  ] as const)('%s is %j', ([pathname, segments]) => {
    expect(pathSegments(pathname)).toEqual(segments)
  })
})
