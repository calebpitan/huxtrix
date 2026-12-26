import { StrictMode } from 'react'

import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { DraftScope } from './DraftScope'
import { TextEditorProvider, useTextEditor } from './TextEditorProvider'
import { type LoadedDraft, copyFromLoaded } from './loaded-draft'

// Counts how often a loaded draft is turned into the editor's copy (its body into the editor's
// string), and does it as the app does.
vi.mock('./loaded-draft', async (importActual) => {
  const actual = await importActual<typeof import('./loaded-draft')>()
  return { ...actual, copyFromLoaded: vi.fn(actual.copyFromLoaded) }
})

const loaded: LoadedDraft = {
  id: '01JF000000000000000000000A',
  revision: 2,
  type: 'article',
  title: 'Loaded',
  subtitle: '',
  body: [{ type: 'p', children: [{ text: 'Words.' }] }],
  bodyFormat: 1,
  spaceId: null,
  tags: [],
  visibility: 'everyone',
  rewardsEnabled: true,
  coverAssetId: null,
  media: [],
  images: null,
}

function Title({ at }: { at: string }) {
  const { draft } = useTextEditor()
  return <output data-testid={at}>{draft.title}</output>
}

test("three scopes of one draft given the same copy build the editor's form of it once", () => {
  // Strict mode runs each scope's lazy initialiser twice, so the store is asked six times.
  render(
    <StrictMode>
      <TextEditorProvider>
        <DraftScope draftId={loaded.id} loaded={loaded}>
          <Title at="app bar" />
        </DraftScope>
        <DraftScope draftId={loaded.id} loaded={loaded} page>
          <Title at="page" />
        </DraftScope>
        <DraftScope draftId={loaded.id} loaded={loaded}>
          <Title at="sidebar" />
        </DraftScope>
      </TextEditorProvider>
    </StrictMode>,
  )

  expect(copyFromLoaded).toHaveBeenCalledOnce()
  for (const at of ['app bar', 'page', 'sidebar']) {
    expect(screen.getByTestId(at).textContent).toBe('Loaded')
  }
})
