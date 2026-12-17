import { act, fireEvent, render, screen } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { createTestTRPC } from '../../../../test/trpc'
import { PublishTagsField } from './tags-field'
import { SUGGEST_DEBOUNCE_MS } from './use-suggested-tags'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function settle(ms = SUGGEST_DEBOUNCE_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const tag = (slug: string) => ({ slug, name: slug })

function renderField(draft?: Partial<Draft>) {
  const trpc = createTestTRPC()
  render(
    <EditorTestProvider draft={draft}>
      <PublishTagsField />
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )
  return trpc
}

const input = () => screen.getByPlaceholderText('Add a tag')
const tags = () => readDraft(screen.getByTestId('draft')).tags

/** Types `text` into the field as one change, as a paste would. */
function type(text: string) {
  fireEvent.change(input(), { target: { value: text } })
}

/** Presses Space, which commits the typed text as a tag. */
function commit() {
  fireEvent.keyDown(input(), { key: ' ' })
}

/** Answers the latest `tag.suggest` call. */
async function answer(trpc: ReturnType<typeof createTestTRPC>, data: unknown) {
  await settle()
  const calls = trpc.callsTo('tag.suggest')
  act(() => calls[calls.length - 1]?.resolve(data))
  await settle(0)
}

test('suggests tags from the server as the author types', async () => {
  const trpc = renderField()

  type('gi')
  await answer(trpc, [tag('git'), tag('github')])

  expect(trpc.callsTo('tag.suggest').map((call) => call.input)).toEqual([{ query: 'gi' }])
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'git',
    'github',
    'Create "gi"',
  ])

  fireEvent.click(screen.getByRole('option', { name: 'github' }))
  expect(tags()).toEqual(['github'])
})

test('creates a tag the catalog does not hold, in its normalized form', async () => {
  const trpc = renderField()

  type('React')
  await answer(trpc, [])

  fireEvent.click(screen.getByRole('option', { name: 'Create "react"' }))
  expect(tags()).toEqual(['react'])
})

test('two spellings that differ only in case or surrounding spaces make one tag', async () => {
  renderField()

  type(' Git')
  commit()
  type('git')
  commit()
  type('GIT ')
  await settle()

  expect(tags()).toEqual(['git'])
  expect(screen.getByText('git')).toBeTruthy()
})

test('a hashtag is the tag without its #', () => {
  renderField()

  type('#Rust')
  commit()

  expect(tags()).toEqual(['rust'])
})

test('a sixth tag is refused with the limit message', async () => {
  renderField({ tags: ['a1', 'b2', 'c3', 'd4', 'e5'] })
  await settle(0)

  type('f6')
  commit()

  expect(tags()).toEqual(['a1', 'b2', 'c3', 'd4', 'e5'])
  expect(screen.getByRole('alert').textContent).toBe('You can add up to 5 tags.')
})

test('when suggestions fail, the field says so and still creates the tag', async () => {
  const trpc = renderField()

  type('rust')
  await settle()
  act(() => trpc.callsTo('tag.suggest')[0]?.reject())
  await settle(0)

  expect(screen.getByText('Suggestions unavailable')).toBeTruthy()
  fireEvent.click(screen.getByRole('option', { name: 'Create "rust"' }))
  expect(tags()).toEqual(['rust'])
})

test('limits what can be typed to 40 characters', () => {
  renderField()
  expect(input().getAttribute('maxlength')).toBe('40')
})
