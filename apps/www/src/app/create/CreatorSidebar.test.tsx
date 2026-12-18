import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { EditorTestProvider } from '../../../test/editor'
import { CreatorSidebar } from './CreatorSidebar'

// The panels hold the space chooser, the outline and the drafts; whether one shows is what matters.
vi.mock('./article-context/panel', () => ({ ArticleContextPanel: () => <p>Article panel</p> }))
vi.mock('./post-context/panel', () => ({ PostContextPanel: () => <p>Post panel</p> }))

test.for([
  ['article', 'Article panel'],
  ['post', 'Post panel'],
] as const)('a readable %s shows its panel', ([type, panel]) => {
  render(
    <EditorTestProvider draft={{ type }}>
      <CreatorSidebar />
    </EditorTestProvider>,
  )

  expect(screen.getByText(panel)).toBeTruthy()
})

test.for(['article', 'post'] as const)(
  'a %s the editor cannot open shows no panel: nothing there can change it',
  (type) => {
    render(
      <EditorTestProvider draft={{ type }} bodyIssue="unreadable">
        <CreatorSidebar />
      </EditorTestProvider>,
    )

    expect(screen.queryByText(/panel/)).toBeNull()
  },
)
