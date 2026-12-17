import { StrictMode, useState } from 'react'

import { act, fireEvent, render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { draftCopy } from '../../../test/editor'
import { DraftScope } from './DraftScope'
import { TextEditorProvider, useActiveDraftRef, useTextEditor } from './TextEditorProvider'
import type { DraftCopy } from './draft-store'

const A = '01JF000000000000000000000A'
const B = '01JF000000000000000000000B'

interface Seen {
  at: string
  key: string | null
  title: string
}

function Probe({ at, seen }: { at: string; seen: Seen[] }) {
  const { draft, scopeKey } = useTextEditor()
  seen.push({ at, key: scopeKey, title: draft.title })
  return <output data-testid={at}>{draft.title}</output>
}

function Writer() {
  const { updateDraft } = useTextEditor()
  return (
    <button type="button" onClick={() => updateDraft({ title: 'Typed' })}>
      Type
    </button>
  )
}

/** A reader above every scope, as the layout's dialogs are: reads the active draft on a click. */
function ActiveReader() {
  const active = useActiveDraftRef()
  const [title, setTitle] = useState<string | null>(null)
  const handleRead = () => setTitle(active.current.title)
  return (
    <button type="button" data-testid="active" onClick={handleRead}>
      {title}
    </button>
  )
}

function readActive() {
  fireEvent.click(screen.getByTestId('active'))
  return screen.getByTestId('active').textContent
}

interface RouteProps {
  draftId: string | null
  copy?: DraftCopy
  seen: Seen[]
}

/** A create route as the layout renders it: the app bar, the page and the sidebar, each scoped. */
function Route({ draftId, copy, seen }: RouteProps) {
  return (
    <>
      <DraftScope draftId={draftId} initial={copy}>
        <Probe at="appbar" seen={seen} />
      </DraftScope>
      <DraftScope draftId={draftId} initial={copy} page>
        <Probe at="page" seen={seen} />
        <Writer />
      </DraftScope>
      <DraftScope draftId={draftId} initial={copy}>
        <Probe at="sidebar" seen={seen} />
      </DraftScope>
    </>
  )
}

function renderCreate(route: RouteProps) {
  const ui = (props: RouteProps) => (
    <StrictMode>
      <TextEditorProvider>
        <ActiveReader />
        <Route {...props} />
      </TextEditorProvider>
    </StrictMode>
  )
  const view = render(ui(route))
  return { navigate: (next: RouteProps) => view.rerender(ui(next)) }
}

const titles = () => ['appbar', 'page', 'sidebar'].map((at) => screen.getByTestId(at).textContent)

test("a draft's first render holds its server copy, in every subtree", () => {
  const seen: Seen[] = []
  renderCreate({ draftId: A, copy: draftCopy({ title: 'Saved A' }), seen })

  expect(titles()).toEqual(['Saved A', 'Saved A', 'Saved A'])
  expect(seen.every((render) => render.title === 'Saved A')).toBe(true)
})

test("the route's scopes share one session: a write in the page shows in the app bar and sidebar", () => {
  const seen: Seen[] = []
  renderCreate({ draftId: A, copy: draftCopy({ title: 'Saved A' }), seen })

  act(() => screen.getByRole('button', { name: 'Type' }).click())

  expect(titles()).toEqual(['Typed', 'Typed', 'Typed'])
  expect(readActive()).toBe('Typed')
})

test('A to B: no render under B ever holds A, and back to A shows A as it was left', () => {
  const seen: Seen[] = []
  const app = renderCreate({ draftId: A, copy: draftCopy({ title: 'Saved A' }), seen })
  act(() => screen.getByRole('button', { name: 'Type' }).click())

  seen.length = 0
  app.navigate({ draftId: B, copy: draftCopy({ title: 'Saved B' }), seen })

  expect(titles()).toEqual(['Saved B', 'Saved B', 'Saved B'])
  expect(seen.filter((render) => render.key === B).map((render) => render.title)).not.toContain(
    'Typed',
  )
  expect(seen.every((render) => render.key === B && render.title === 'Saved B')).toBe(true)
  expect(readActive()).toBe('Saved B')

  // The cached copy comes back with the navigation; the unsaved edit wins.
  app.navigate({ draftId: A, copy: draftCopy({ title: 'Saved A' }), seen })
  expect(titles()).toEqual(['Typed', 'Typed', 'Typed'])
})

test('a draft to /create: the new draft, with nothing of the saved one', () => {
  const seen: Seen[] = []
  const app = renderCreate({ draftId: A, copy: draftCopy({ title: 'Saved A' }), seen })

  app.navigate({ draftId: null, seen })

  expect(titles()).toEqual(['', '', ''])
  expect(readActive()).toBe('')
})

test('a newer copy of a left draft with no unsaved change replaces it; a shown one is kept', () => {
  const seen: Seen[] = []
  const app = renderCreate({ draftId: A, copy: draftCopy({ title: 'Saved A' }, 1), seen })

  // Shown: a refresh's copy is ignored.
  app.navigate({ draftId: A, copy: draftCopy({ title: 'Refreshed' }, 2), seen })
  expect(titles()).toEqual(['Saved A', 'Saved A', 'Saved A'])

  app.navigate({ draftId: B, seen })
  app.navigate({ draftId: A, copy: draftCopy({ title: 'Saved again' }, 3), seen })
  expect(titles()).toEqual(['Saved again', 'Saved again', 'Saved again'])
})

test('two providers never share a session', () => {
  const seen: Seen[] = []
  render(
    <>
      <TextEditorProvider>
        <DraftScope draftId={null}>
          <Probe at="first" seen={seen} />
          <Writer />
        </DraftScope>
      </TextEditorProvider>
      <TextEditorProvider>
        <DraftScope draftId={null}>
          <Probe at="second" seen={seen} />
        </DraftScope>
      </TextEditorProvider>
    </>,
  )

  act(() => screen.getByRole('button', { name: 'Type' }).click())

  expect(screen.getByTestId('first').textContent).toBe('Typed')
  expect(screen.getByTestId('second').textContent).toBe('')
})

test('useTextEditor outside a scope throws', () => {
  function Outside() {
    useTextEditor()
    return null
  }
  // React reports the thrown error too; the test reads it from the throw.
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    expect(() =>
      render(
        <TextEditorProvider>
          <Outside />
        </TextEditorProvider>,
      ),
    ).toThrow(/DraftScope/)
  } finally {
    quiet.mockRestore()
  }
})

interface ScopesProps {
  pages: { id: string; title: string }[]
  slots: { slot: string; id: string; title: string }[]
}

/** Page and slot scopes placed freely, as a slot that remounts on its own would leave them. */
function Scopes({ pages, slots }: ScopesProps) {
  return (
    <StrictMode>
      <TextEditorProvider>
        <ActiveReader />
        {slots.map(({ slot, id, title }) => (
          <DraftScope key={slot} draftId={id} initial={draftCopy({ title })}>
            <span />
          </DraftScope>
        ))}
        {pages.map(({ id, title }) => (
          <DraftScope key={`page-${id}`} draftId={id} initial={draftCopy({ title })} page>
            <span />
          </DraftScope>
        ))}
      </TextEditorProvider>
    </StrictMode>
  )
}

const onA = { id: A, title: 'Saved A' }
const onB = { id: B, title: 'Saved B' }
const appBarOnA = { slot: 'appbar', ...onA }
const sidebarOnA = { slot: 'sidebar', ...onA }

test("the active draft is the page's: a slot scope that mounts later does not take it", () => {
  const view = render(<Scopes pages={[onB]} slots={[appBarOnA]} />)
  expect(readActive()).toBe('Saved B')

  // A sidebar scope for A mounts on its own, after the page.
  view.rerender(<Scopes pages={[onB]} slots={[appBarOnA, sidebarOnA]} />)

  expect(readActive()).toBe('Saved B')
})

test('when the page unmounts there is no active draft, even while a slot shows the same one', () => {
  const view = render(<Scopes pages={[onA]} slots={[appBarOnA]} />)
  expect(readActive()).toBe('Saved A')

  view.rerender(<Scopes pages={[]} slots={[appBarOnA]} />)

  expect(readActive()).toBe('')
})

test("an old page scope that unmounts after a newer one mounted leaves the newer one's draft", () => {
  const view = render(<Scopes pages={[onA]} slots={[]} />)
  view.rerender(<Scopes pages={[onA, onB]} slots={[]} />)
  expect(readActive()).toBe('Saved B')

  view.rerender(<Scopes pages={[onB]} slots={[]} />)

  expect(readActive()).toBe('Saved B')
})
