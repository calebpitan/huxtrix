import { render } from '@testing-library/react'

import { useNavigationGuard } from 'next-navigation-guard'
import { beforeEach, expect, test, vi } from 'vitest'

import { EditorTestProvider } from '../../../test/editor'
import { CreateNavigationGuard } from './navigation-guard'

// The package decides when to call `enabled`; the test reads the guard's answer from it directly.
vi.mock('next-navigation-guard', () => ({
  useNavigationGuard: vi.fn(() => ({ active: false, accept: vi.fn(), reject: vi.fn() })),
}))

beforeEach(() => {
  vi.mocked(useNavigationGuard).mockClear()
})

type GuardOptions = NonNullable<Parameters<typeof useNavigationGuard>[0]>
type NavigationType = Parameters<Extract<GuardOptions['enabled'], CallableFunction>>[0]['type']
type Asks = (to: string, type?: NavigationType) => boolean

/** Renders the guard over a page whose draft has `body`, and returns its decision. */
function guardOver(body: string): Asks {
  render(
    <EditorTestProvider draft={{ body }}>
      <CreateNavigationGuard />
    </EditorTestProvider>,
  )
  const enabled = vi.mocked(useNavigationGuard).mock.calls.at(-1)?.[0]?.enabled
  if (typeof enabled !== 'function') throw new Error('The guard decides per navigation')
  return (to, type = 'push') => enabled({ to, type })
}

const WRITTEN = JSON.stringify([{ type: 'p', children: [{ text: 'Unsaved words' }] }])

test('content and a destination outside /create: it asks', () => {
  const asks = guardOver(WRITTEN)

  expect(asks('/')).toBe(true)
  expect(asks('/ada', 'popstate')).toBe(true)
  expect(asks('https://example.test/elsewhere', 'replace')).toBe(true)
  // A path that only starts with the same letters is outside.
  expect(asks('/created')).toBe(true)
})

test('an empty body: it lets the author leave', () => {
  expect(guardOver('')('/')).toBe(false)
})

test('a destination inside /create: it does not ask', () => {
  const asks = guardOver(WRITTEN)

  expect(asks('/create')).toBe(false)
  expect(asks('/create/publish')).toBe(false)
  expect(asks('/create/publish?step=1#top')).toBe(false)
})

test('closing or reloading the tab (beforeunload): it does not ask', () => {
  expect(guardOver(WRITTEN)('/', 'beforeunload')).toBe(false)
})
