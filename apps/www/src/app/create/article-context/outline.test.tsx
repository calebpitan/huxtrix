import { render, screen } from '@testing-library/react'

import { useEditorRef, useSelectionVersion, useValueVersion } from 'platejs/react'
import { expect, test, vi } from 'vitest'

import { EditorTestProvider } from '../../../../test/editor'
import { ArticleOutline } from './outline'

// Plate's lookups are replaced so the test sees which editor the outline asks for.
vi.mock('platejs/react', async (importActual) => ({
  ...(await importActual<typeof import('platejs/react')>()),
  useEditorRef: vi.fn(() => ({ children: [], selection: null })),
  useValueVersion: vi.fn(() => null),
  useSelectionVersion: vi.fn(() => null),
}))

const DRAFT_ID = '01JF000000000000000000000A'

test("asks for its own draft's editor by id, never the controller's primary one", () => {
  render(
    <EditorTestProvider draftId={DRAFT_ID}>
      <ArticleOutline />
    </EditorTestProvider>,
  )

  expect(screen.getByText('No headings yet')).toBeTruthy()
  for (const lookup of [useEditorRef, useValueVersion, useSelectionVersion]) {
    expect(vi.mocked(lookup).mock.calls.length).toBeGreaterThan(0)
    expect(vi.mocked(lookup).mock.calls.every(([id]) => id === `article:${DRAFT_ID}`)).toBe(true)
  }
})

test('the new draft of /create asks for article:new', () => {
  vi.mocked(useEditorRef).mockClear()
  render(
    <EditorTestProvider>
      <ArticleOutline />
    </EditorTestProvider>,
  )

  expect(vi.mocked(useEditorRef).mock.calls.at(-1)?.[0]).toBe('article:new')
})
