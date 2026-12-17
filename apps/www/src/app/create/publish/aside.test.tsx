import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { EditorTestProvider } from '../../../../test/editor'
import { PublishAside } from './aside'

// What the aside holds is not what this reads; whether it shows is.
vi.mock('@/compositions/card/FeedPreview', () => ({ FeedPreviewCard: () => <p>Feed card</p> }))
vi.mock('@/compositions/editor/use-spaces', () => ({ useChosenSpace: () => ({ kind: 'none' }) }))
vi.mock('../signed-in-author', () => ({
  useSignedInAuthor: () => ({ name: 'Ada', initials: 'A', avatarUrl: undefined }),
}))
vi.mock('./PublishPreviewButton', () => ({ PublishPreviewButton: () => <button>Preview</button> }))
vi.mock('./checklist', () => ({ PublishChecklist: () => <p>Checklist</p> }))
vi.mock('./feed-note', () => ({ PublishFeedNote: () => null }))

test('a readable article shows its preview and checklist', () => {
  render(
    <EditorTestProvider draft={{ type: 'article', title: 'T' }}>
      <PublishAside />
    </EditorTestProvider>,
  )

  expect(screen.getByText('Feed card')).toBeTruthy()
  expect(screen.getByText('Checklist')).toBeTruthy()
})

test('an article the editor cannot open shows nothing beside its publish step', () => {
  render(
    <EditorTestProvider draft={{ type: 'article', title: 'T' }} bodyIssue="unreadable">
      <PublishAside />
    </EditorTestProvider>,
  )

  expect(screen.queryByText('Feed card')).toBeNull()
  expect(screen.queryByText('Checklist')).toBeNull()
  expect(screen.queryAllByRole('button')).toEqual([])
})
