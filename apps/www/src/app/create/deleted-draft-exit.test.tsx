import { act, render, screen } from '@testing-library/react'

import { afterEach, describe, expect, test, vi } from 'vitest'

import { forgetDeletedDrafts, markDraftDeleted } from '@/compositions/drafts/deleted-drafts'

import { EditorTestProvider, createStoreProbe } from '../../../test/editor'
import { mockNextNavigation, router } from '../../../test/next-navigation'
import { CreatorMain } from './main'

vi.mock('next/navigation', () => mockNextNavigation())
// The editor itself is not what this reads.
vi.mock('next/dynamic', () => ({ default: () => () => <p>Editor</p> }))

const id = '01JF000000000000000000000A'
const { StoreProbe, heldStore } = createStoreProbe()

afterEach(() => {
  forgetDeletedDrafts()
})

test('Back to a draft this tab deleted leaves for the drafts page and shows nothing of it', () => {
  markDraftDeleted(id)
  render(
    <EditorTestProvider draft={{ title: 'Deleted' }} draftId={id}>
      <CreatorMain />
    </EditorTestProvider>,
  )

  expect(router.replace).toHaveBeenCalledExactlyOnceWith('/create/drafts')
  expect(screen.queryByText('Editor')).toBeNull()
})

test('any other draft opens as usual', () => {
  markDraftDeleted('01JF000000000000000000000B')
  render(
    <EditorTestProvider draftId={id}>
      <CreatorMain />
    </EditorTestProvider>,
  )

  expect(router.replace).not.toHaveBeenCalled()
  expect(screen.getByText('Editor')).toBeTruthy()
})

describe('while the draft is on screen', () => {
  function renderOpen() {
    render(
      <EditorTestProvider draft={{ title: 'Open' }} draftId={id}>
        <StoreProbe />
        <CreatorMain />
      </EditorTestProvider>,
    )
    expect(screen.getByText('Editor')).toBeTruthy()
    return heldStore()
  }

  test('the store dropping a draft this tab deleted takes the page to the drafts page', async () => {
    const store = renderOpen()

    const paused = await act(() => store.pauseSaving(id))
    markDraftDeleted(id)
    act(() => paused.drop())

    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/create/drafts')
    expect(screen.queryByText('Editor')).toBeNull()
  })

  test('a drop for another reason (a publish) leaves the page to its own flow', async () => {
    const store = renderOpen()

    const paused = await act(() => store.pauseSaving(id))
    act(() => paused.drop())

    expect(router.replace).not.toHaveBeenCalled()
  })
})
