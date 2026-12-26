import { renderHook } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { mockNextNavigation, setNavigation } from '../../test/next-navigation'
import { useCallbackPath } from './use-callback-path'

vi.mock('next/navigation', () => mockNextNavigation())

test('joins the current pathname and query', () => {
  setNavigation({ pathname: '/create/publish', search: 'x=1&y=2' })

  const { result } = renderHook(() => useCallbackPath())

  expect(result.current).toBe('/create/publish?x=1&y=2')
})

test('is the pathname alone when there is no query', () => {
  setNavigation({ pathname: '/create' })

  const { result } = renderHook(() => useCallbackPath())

  expect(result.current).toBe('/create')
})
