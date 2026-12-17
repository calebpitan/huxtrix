import { fireEvent, render, screen } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider } from '../../../test/editor'
import { mockNextNavigation, router, setNavigation } from '../../../test/next-navigation'
import { CreatorAppBar } from './CreatorAppBar'

vi.mock('next/navigation', () => mockNextNavigation())

const requestPublish = vi.fn()
vi.mock('./publish/request', () => ({ usePublishRequest: () => ({ requestPublish }) }))

// Only whether the dialog opens matters here.
vi.mock('./confirm-post-dialog', () => ({
  ConfirmPostDialog: ({ open }: { open: boolean }) => (open ? <p>Post dialog</p> : null),
}))

const id = '01JF000000000000000000000A'

// The app bar portals into the root layout's top bar; this stands in for it.
let topbar: HTMLElement
beforeEach(() => {
  topbar = document.createElement('div')
  topbar.id = 'topbar'
  document.body.append(topbar)
})
afterEach(() => {
  topbar.remove()
  requestPublish.mockReset()
})

function renderAppBar(pathname: string, draft: Partial<Draft>, draftId: string | null = null) {
  setNavigation({ pathname })
  render(
    <EditorTestProvider draft={draft} draftId={draftId}>
      <CreatorAppBar />
    </EditorTestProvider>,
  )
}

test.for([
  ['/create', null],
  [`/create/${id}`, id],
] as const)("on %s, a short post's primary action opens the Post dialog", ([pathname, draftId]) => {
  renderAppBar(pathname, { type: 'post', body: 'x' }, draftId)

  fireEvent.click(screen.getByRole('button', { name: 'Post' }))

  expect(screen.getByText('Post dialog')).toBeTruthy()
  expect(router.push).not.toHaveBeenCalled()
})

test.for([
  ['/create', null, '/create/publish'],
  [`/create/${id}`, id, `/create/${id}/publish`],
] as const)(
  'on %s, an article goes on with Next to its own publish step',
  ([pathname, draftId, next]) => {
    renderAppBar(pathname, { type: 'article' }, draftId)

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    expect(router.push).toHaveBeenCalledExactlyOnceWith(next)
  },
)

test.for([
  ['/create/publish', null, '/create'],
  [`/create/${id}/publish`, id, `/create/${id}`],
] as const)(
  'on %s, Publish asks to publish and Back returns to its editor',
  ([pathname, draftId, back]) => {
    renderAppBar(pathname, { type: 'article' }, draftId)

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(requestPublish).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(router.push).toHaveBeenCalledExactlyOnceWith(back)
  },
)
