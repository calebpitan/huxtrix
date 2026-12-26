import { fireEvent, render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider } from '@/compositions/editor/TextEditorProvider'
import type { LoadedDraft } from '@/compositions/editor/loaded-draft'

import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { createTestTRPC } from '../../../test/trpc'
import { PostCreator } from './creator'
import { draftsReturnPath, forgetDraftsReturn } from './drafts-return'
import { CreatePlateController } from './plate-controller'
import { PublishRequestProvider } from './publish/request'

vi.mock('next/navigation', () => mockNextNavigation())
// The composer shows who is signed in; that is not what these tests read.
vi.mock('./signed-in-author', () => ({
  useSignedInAuthor: () => ({ name: 'Ada', initials: 'A', avatarUrl: undefined }),
}))

// @platejs/math imports KaTeX's stylesheet, which Node cannot load; nothing here uses math.
vi.mock('@/components/editor/plugins/math-kit', () => ({ MathKit: [] }))
vi.mock('@platejs/math', () => ({
  insertEquation: vi.fn(),
  insertInlineEquation: vi.fn(),
  getEquationHtml: vi.fn(() => ''),
}))
vi.mock('@platejs/math/react', () => ({
  useEquationElement: vi.fn(),
  useEquationInput: vi.fn(() => ({ props: {} })),
}))

const loaded: LoadedDraft = {
  id: '01JF000000000000000000000A',
  revision: 3,
  type: 'article',
  title: 'A saved title',
  subtitle: 'A saved subtitle',
  body: [{ type: 'p', children: [{ text: 'Saved words.' }] }],
  bodyFormat: 1,
  spaceId: null,
  tags: [],
  visibility: 'everyone',
  rewardsEnabled: true,
  coverAssetId: null,
  media: [],
  images: null,
}

function renderCreator(draft: LoadedDraft) {
  const trpc = createTestTRPC()
  render(
    <TextEditorProvider>
      <CreatePlateController>
        <PublishRequestProvider>
          <DraftScope draftId={draft.id} loaded={draft} page>
            <PostCreator />
          </DraftScope>
        </PublishRequestProvider>
      </CreatePlateController>
    </TextEditorProvider>,
    { wrapper: trpc.wrapper },
  )
}

test("a loaded article's first render holds its title, subtitle and body", () => {
  renderCreator(loaded)

  expect(screen.getByDisplayValue('A saved title')).toBeTruthy()
  expect(screen.getByDisplayValue('A saved subtitle')).toBeTruthy()
  expect(screen.getByText('Saved words.')).toBeTruthy()
})

test('a loaded short post opens in the post composer with its text', () => {
  renderCreator({ ...loaded, type: 'post', title: '' })

  expect(screen.queryByDisplayValue('A saved subtitle')).toBeNull()
  expect(screen.getByText('Saved words.')).toBeTruthy()
})

test.for(['an article', 'a short post'] as const)(
  'a body the editor cannot open, in %s: the notice names the draft, and nothing else is offered',
  (kind) => {
    renderCreator({ ...loaded, type: kind === 'an article' ? 'article' : 'post', bodyFormat: 99 })

    expect(
      screen.getByRole('heading', { name: '“A saved title” can’t be opened here' }),
    ).toBeTruthy()
    expect(screen.queryByText('Saved words.')).toBeNull()
    expect(document.querySelector('[data-slate-editor]')).toBeNull()
    // No type switch, Preview, Save draft, Next or Post; no word count.
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryByText(/\bwords?\b/)).toBeNull()
  },
)

// jsdom lays nothing out, so this pins the rule that keeps the page from scrolling sideways rather
// than measuring a width; the widths are checked in a browser.
test('the notice heading carries [overflow-wrap:anywhere] and its section min-w-0, for a title with a long unbroken run (class pinned: jsdom cannot measure layout)', () => {
  renderCreator({ ...loaded, title: `${'a_'.repeat(48)} and more`, bodyFormat: 99 })

  const heading = screen.getByRole('heading', { name: /can’t be opened here$/ })
  expect(heading.className).toContain('[overflow-wrap:anywhere]')
  expect(heading.closest('section')?.className).toContain('min-w-0')
})

test('an untitled draft the editor cannot open is "This draft"', () => {
  renderCreator({ ...loaded, title: '', bodyFormat: 99 })

  expect(screen.getByRole('heading', { name: 'This draft can’t be opened here' })).toBeTruthy()
})

test('the notice is the way out: a link to the drafts page, whose Back returns here', () => {
  forgetDraftsReturn()
  setNavigation({ pathname: `/create/${loaded.id}` })
  renderCreator({ ...loaded, bodyFormat: 99 })

  const link = screen.getByRole('link', { name: 'See your drafts' })
  expect(link.getAttribute('href')).toBe('/create/drafts')
  fireEvent.click(link)
  expect(draftsReturnPath()).toBe(`/create/${loaded.id}`)
})
