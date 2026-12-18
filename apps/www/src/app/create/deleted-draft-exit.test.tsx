import { render, screen } from '@testing-library/react'

import { afterEach, expect, test, vi } from 'vitest'

import { forgetDeletedDrafts, markDraftDeleted } from '@/compositions/drafts/deleted-drafts'

import { EditorTestProvider } from '../../../test/editor'
import { mockNextNavigation, router } from '../../../test/next-navigation'
import { CreatorMain } from './main'

vi.mock('next/navigation', () => mockNextNavigation())
// The editor itself is not what this reads.
vi.mock('next/dynamic', () => ({ default: () => () => <p>Editor</p> }))

const id = '01JF000000000000000000000A'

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
