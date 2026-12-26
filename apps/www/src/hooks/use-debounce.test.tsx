import { act, renderHook } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useDebounce } from './use-debounce'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

test('returns the first value until the delay passes, then the latest', () => {
  const { result, rerender } = renderHook(({ value }) => useDebounce(value, 100), {
    initialProps: { value: 'a' },
  })

  rerender({ value: 'b' })
  expect(result.current).toBe('a')

  act(() => {
    vi.advanceTimersByTime(100)
  })
  expect(result.current).toBe('b')
})

test('a change inside the delay starts the wait again', () => {
  const { result, rerender } = renderHook(({ value }) => useDebounce(value, 100), {
    initialProps: { value: 'a' },
  })

  rerender({ value: 'b' })
  act(() => {
    vi.advanceTimersByTime(60)
  })
  rerender({ value: 'c' })
  act(() => {
    vi.advanceTimersByTime(60)
  })
  expect(result.current).toBe('a')

  act(() => {
    vi.advanceTimersByTime(40)
  })
  expect(result.current).toBe('c')
})
