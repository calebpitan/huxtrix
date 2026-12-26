import { act, renderHook } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { createTestTRPC } from '../../../../test/trpc'
import { SUGGEST_DEBOUNCE_MS, useSuggestedTags } from './use-suggested-tags'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

/** Lets the debounce run out and React Query send what it queued. */
async function settle(ms = SUGGEST_DEBOUNCE_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const tag = (slug: string) => ({ slug, name: slug })

function renderSuggestedTags() {
  const trpc = createTestTRPC()
  const view = renderHook(({ text }) => useSuggestedTags(text), {
    initialProps: { text: '' },
    wrapper: trpc.wrapper,
  })
  return { trpc, ...view }
}

test('sends nothing for text that holds no tag', async () => {
  const { trpc, result, rerender } = renderSuggestedTags()

  for (const text of ['', '   ', '#', '...']) {
    rerender({ text })
    await settle()
  }

  expect(trpc.calls).toEqual([])
  expect(result.current).toEqual({ prefix: '', suggestions: [], failed: false })
})

test('asks for the normalized text', async () => {
  const { trpc, rerender } = renderSuggestedTags()

  rerender({ text: ' #Gi' })
  await settle()

  expect(trpc.callsTo('tag.suggest').map((call) => call.input)).toEqual([{ query: 'gi' }])
})

test('a slow answer for an older prefix does not replace a newer one', async () => {
  const { trpc, result, rerender } = renderSuggestedTags()

  rerender({ text: 'g' })
  await settle()
  rerender({ text: 'gi' })
  await settle()

  const [forG, forGi] = trpc.callsTo('tag.suggest')
  expect(forG?.input).toEqual({ query: 'g' })
  expect(forGi?.input).toEqual({ query: 'gi' })

  // `gi` answers first, `g` after it.
  act(() => forGi?.resolve([tag('git'), tag('github')]))
  await settle(0)
  act(() => forG?.resolve([tag('gaming'), tag('git'), tag('go'), tag('gulp')]))
  await settle(0)

  expect(result.current.suggestions.map((item) => item.slug)).toEqual(['git', 'github'])
})

test('while a longer prefix loads, keeps only the earlier answers that still match', async () => {
  const { trpc, result, rerender } = renderSuggestedTags()

  rerender({ text: 'g' })
  await settle()
  act(() => trpc.callsTo('tag.suggest')[0]?.resolve([tag('gaming'), tag('git'), tag('go')]))
  await settle(0)

  rerender({ text: 'gi' })

  expect(result.current.suggestions.map((item) => item.slug)).toEqual(['git'])
})

test('a failed request says so, and leaves the prefix usable', async () => {
  const { trpc, result, rerender } = renderSuggestedTags()

  rerender({ text: 'react' })
  await settle()
  act(() => trpc.callsTo('tag.suggest')[0]?.reject())
  await settle(0)

  expect(result.current).toEqual({ prefix: 'react', suggestions: [], failed: true })
})
