import { fireEvent, render, screen, within } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider } from '../../../test/editor'
import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { CreatorAppBar } from './CreatorAppBar'
import { DraftsLink } from './DraftsLink'
import { CreateHeader } from './create-header'
import { draftsReturnPath, forgetDraftsReturn } from './drafts-return'

vi.mock('next/navigation', () => mockNextNavigation())
vi.mock('./publish/request', () => ({ usePublishRequest: () => ({ requestPublish: vi.fn() }) }))
vi.mock('./confirm-post-dialog', () => ({ ConfirmPostDialog: () => null }))
// The header's other controls reach the editor's styles, which jsdom cannot load; only the link
// is looked for there.
vi.mock('./create-primary-button', () => ({ CreatePrimaryButton: () => null }))
vi.mock('./draft-status', () => ({ DraftStatus: () => null }))
vi.mock('./draft-type-toggle', () => ({ DraftTypeToggle: () => null }))
vi.mock('./preview-button', () => ({ PreviewButton: () => null }))
vi.mock('./save-draft-button', () => ({ SaveDraftButton: () => null }))

const joins = vi.hoisted(() => ({
  saveNow: vi.fn(),
  subscribeSaved: vi.fn(() => () => undefined),
  pauseSaving: vi.fn(),
}))
vi.mock('@/compositions/drafts/draft-joins', () => ({ useDraftListJoins: () => joins }))

const id = '01JF000000000000000000000A'

// The app bar portals into the root layout's top bar; this stands in for it.
let topbar: HTMLElement
beforeEach(() => {
  topbar = document.createElement('div')
  topbar.id = 'topbar'
  document.body.append(topbar)
  forgetDraftsReturn()
})
afterEach(() => {
  topbar.remove()
  vi.clearAllMocks()
})

function renderIn(children: React.ReactNode, pathname: string, draft: Partial<Draft>) {
  setNavigation({ pathname })
  render(
    <EditorTestProvider draft={draft} draftId={id}>
      {children}
    </EditorTestProvider>,
  )
}

const draftsLink = (within_: HTMLElement = document.body) =>
  within(within_).queryByRole('link', { name: 'Drafts' })

describe('DraftsLink', () => {
  test('opens /create/drafts, remembers where it was followed from, and starts the save', () => {
    renderIn(<DraftsLink />, `/create/${id}`, { type: 'article' })

    const link = draftsLink()
    expect(link?.getAttribute('href')).toBe('/create/drafts')
    if (link) fireEvent.click(link)

    expect(draftsReturnPath()).toBe(`/create/${id}`)
    expect(joins.saveNow).toHaveBeenCalledExactlyOnceWith(id)
  })

  // jsdom has no widths: the rule is the class, which the browser applies.
  test.for([
    ['an article', 'article', true],
    ['a short post', 'post', false],
  ] as const)(
    'for %s, it hides from xl exactly when the side panel shows Drafts there',
    ([, type, hidesAtXl]) => {
      renderIn(<DraftsLink />, `/create/${id}`, { type })

      expect(draftsLink()?.className.split(' ').includes('xl:hidden')).toBe(hidesAtXl)
    },
  )
})

describe('where it is', () => {
  test('in the create header, from lg', () => {
    renderIn(<CreateHeader />, `/create/${id}`, { type: 'article' })

    const header = screen.getByRole('banner')
    expect(header.className.split(' ')).toEqual(expect.arrayContaining(['hidden', 'lg:block']))
    expect(draftsLink(header)).toBeTruthy()
  })

  test('in the create app bar on the editor step, below lg', () => {
    renderIn(<CreatorAppBar />, `/create/${id}`, { type: 'post', body: 'x' })

    expect(draftsLink(topbar)).toBeTruthy()
  })

  test('not on the publish step', () => {
    renderIn(<CreatorAppBar />, `/create/${id}/publish`, { type: 'article' })

    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy()
    expect(draftsLink()).toBeNull()
  })
})
