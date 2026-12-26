// Where the conflict dialog (#72) sends focus once a choice replaced the draft: into the remounted
// editor on the editor page, to the heading on the publish step.
import { type ReactNode, useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'

import { loadConflictDialog } from '@/compositions/drafts/conflict-dialog-loader'
import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider, useTextEditor } from '@/compositions/editor/TextEditorProvider'
import type { SavedCopy } from '@/compositions/editor/conflict-copy'
import { CONFLICT_COPY } from '@/compositions/editor/draft-save-copy'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'
import type { DraftSession } from '@/compositions/editor/draft-store'
import type { LoadedDraft } from '@/compositions/editor/loaded-draft'

import { conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { createFakeSaving } from '../../../test/draft-saving'
import { createStoreProbe } from '../../../test/editor'
import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { createTestTRPC } from '../../../test/trpc'
import { CreatePrimaryButton } from './create-primary-button'
import { PostCreator } from './creator'
import { CreatePlateController } from './plate-controller'
import { PublishRequestProvider } from './publish/request'
import { PublishStep } from './publish/step'

vi.mock('next/navigation', () => mockNextNavigation())
vi.mock('@/hooks/use-breakpoint', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-breakpoint')>()),
  useCurrentBreakpoint: () => 'md',
}))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))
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

const ID = '01JF000000000000000000000A'
const loaded: LoadedDraft = {
  id: ID,
  revision: 4,
  type: 'article',
  title: 'Mine',
  subtitle: '',
  body: storedBody('Words on this device.'),
  bodyFormat: 1,
  spaceId: null,
  tags: [],
  visibility: 'everyone',
  rewardsEnabled: true,
  coverAssetId: null,
  media: [],
  images: { images: [], complete: true },
}

// The dialog's code is a chunk of its own (`loadConflictDialog`). Fetched here, before any test,
// so no test waits on how fast that import is: the first conflict of the file used to pay for it
// inside a find's one second, on a slow runner. The hook gets a minute, not its default ten
// seconds: on that runner the test that paid for the import once ran past its five.
beforeAll(async () => {
  await loadConflictDialog()
}, 60_000)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  vi.useRealTimers()
})

function SessionProbe({ onSession }: { onSession: (session: DraftSession) => void }) {
  const { session } = useTextEditor()
  useEffect(() => {
    onSession(session)
  })
  return null
}

function renderPage(page: ReactNode) {
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  const held: { session?: DraftSession } = {}
  render(
    <TextEditorProvider>
      <StoreProbe />
      <CreatePlateController>
        <PublishRequestProvider>
          <DraftScope draftId={ID} loaded={loaded} page>
            {page}
            <SessionProbe onSession={(session) => (held.session = session)} />
          </DraftScope>
        </PublishRequestProvider>
      </CreatePlateController>
    </TextEditorProvider>,
    { wrapper: createTestTRPC().wrapper },
  )
  heldStore().enableSaving(fake.saving)
  return { fake, held }
}

async function chooseSavedCopyOn(page: ReactNode, copy: Partial<SavedCopy> = {}) {
  const { fake, held } = renderPage(page)

  act(() => held.session?.updateDraft({ subtitle: 'Edited here' }))
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const saved = savedCopy(ID, {
    title: 'Saved title',
    body: storedBody('Words saved elsewhere.'),
    ...copy,
  })
  await act(() => fake.calls[0]?.answer(conflictWith(saved)))
  const dialog = await screen.findByRole('alertdialog')

  fireEvent.click(within(dialog).getByRole('button', { name: CONFLICT_COPY.useSaved.label }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
}

/** The focus requests the page sent, and whether an editor took each */
function focusRequests(dispatched: { mock: { calls: [Event][]; results: { value: unknown }[] } }) {
  return dispatched.mock.calls.flatMap(([event], index) =>
    event.type === 'hux:editor-focus' && event instanceof CustomEvent
      ? [{ place: event.detail as unknown, taken: dispatched.mock.results[index]?.value === false }]
      : [],
  )
}

test.for([
  ['Keep this version', CONFLICT_COPY.keep.label],
  ['Keep both', CONFLICT_COPY.keepBoth.label],
] as const)('%s on the article asks the editor for its caret where it was', async ([, label]) => {
  setNavigation({ pathname: `/create/${ID}` })
  const dispatched = vi.spyOn(window, 'dispatchEvent')
  const { fake, held } = renderPage(<PostCreator />)
  act(() => held.session?.updateDraft({ subtitle: 'Edited here' }))
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await act(() => fake.calls[0]?.answer(conflictWith(savedCopy(ID, { title: 'Saved title' }))))
  const dialog = await screen.findByRole('alertdialog')

  fireEvent.click(within(dialog).getByRole('button', { name: label }))
  if (label === CONFLICT_COPY.keepBoth.label) {
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer(fake.applied(fake.calls[1].request)))
  }
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

  await waitFor(() => expect(focusRequests(dispatched)).toEqual([{ place: 'kept', taken: true }]))
})

test('on the editor page, the saved copy is a new editor with its text, and focus goes into it', async () => {
  setNavigation({ pathname: `/create/${ID}` })
  const dispatched = vi.spyOn(window, 'dispatchEvent')
  await chooseSavedCopyOn(<PostCreator />)
  // The article's new editor, at its top
  expect(focusRequests(dispatched)).toEqual([{ place: 'start', taken: true }])

  expect(screen.getByDisplayValue('Saved title')).toBeTruthy()
  expect(screen.getByText('Words saved elsewhere.')).toBeTruthy()
  expect(screen.queryByText('Words on this device.')).toBeNull()
  const editable = document.querySelector('[data-slate-editor="true"]')
  await waitFor(() => expect(document.activeElement).toBe(editable))
})

test('a short post replaced by its saved copy is a new composer with the copy’s text', async () => {
  setNavigation({ pathname: `/create/${ID}` })
  const dispatched = vi.spyOn(window, 'dispatchEvent')
  loaded.type = 'post'
  loaded.title = ''
  try {
    await chooseSavedCopyOn(<PostCreator />, { type: 'post', title: '' })
  } finally {
    loaded.type = 'article'
    loaded.title = 'Mine'
  }

  expect(screen.getByText('Words saved elsewhere.')).toBeTruthy()
  expect(screen.queryByText('Words on this device.')).toBeNull()
  // The page asked the new composer for the caret after its text, and the composer took it
  // (`focusEditorAt` pins the call; jsdom does not keep Slate's selection through a focus).
  expect(focusRequests(dispatched)).toEqual([{ place: 'end', taken: true }])
  const editable = document.querySelector('[data-slate-editor="true"]')
  await waitFor(() => expect(document.activeElement).toBe(editable))
})

test('a conflict met while the confirmation is open closes it: one modal at a time', async () => {
  setNavigation({ pathname: `/create/${ID}/publish` })
  loaded.spaceId = '01M9Y2C500074A10NRQBD1ETSP'
  const page = (
    <>
      <CreatePrimaryButton />
      <PublishStep />
    </>
  )
  const { fake, held } = renderPage(page)
  loaded.spaceId = null

  act(() => held.session?.updateDraft({ title: 'Mine, edited' }))
  fireEvent.click(screen.getByRole('button', { name: /^Publish$/ }))
  expect(await screen.findByRole('dialog', { name: 'Publish this?' })).toBeTruthy()

  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await act(() => fake.calls[0]?.answer(conflictWith(savedCopy(ID))))

  const dialog = await screen.findByRole('alertdialog')
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Publish this?', hidden: true })).toBeNull(),
  )
  fireEvent.click(within(dialog).getByRole('button', { name: CONFLICT_COPY.useSaved.label }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

  const heading = screen.getByRole('heading', { level: 1, name: 'Ready to publish?' })
  await waitFor(() => expect(document.activeElement).toBe(heading))
  expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
})

test.for(['editor', 'publish step'] as const)(
  'N2: on the %s, the header and the notices under it are one block that sticks from lg up, and the toolbar sits below it',
  async (page) => {
    setNavigation({ pathname: page === 'editor' ? `/create/${ID}` : `/create/${ID}/publish` })
    renderPage(page === 'editor' ? <PostCreator /> : <PublishStep />)

    const top = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-component="create-top"]')
      if (!found) throw new Error('No top block')
      return found
    })
    expect(top.className.split(' ')).toEqual(expect.arrayContaining(['lg:sticky', 'lg:top-0']))
    // The header, the save alert's place and the conflict's lines are all inside it.
    expect(top.querySelector('header')).not.toBeNull()
    expect(top.querySelector('[data-component="conflict-status"]')).not.toBeNull()
    // The header no longer sticks on its own: the block does.
    expect(top.querySelector('header')?.className).not.toMatch(/\bsticky\b/)
    // Its height is what the toolbar sticks under, on the element both share.
    expect(top.parentElement?.style.getPropertyValue('--create-header-height')).toMatch(/^\d+px$/)
    if (page === 'editor') {
      const toolbar = top.parentElement?.querySelector(
        '.lg\\:top-\\[var\\(--create-header-height\\,0px\\)\\]',
      )
      expect(toolbar).not.toBeNull()
      expect(top.contains(toolbar ?? null)).toBe(false)
    }
  },
)

test('on the publish step, focus goes to its heading', async () => {
  setNavigation({ pathname: `/create/${ID}/publish` })
  await chooseSavedCopyOn(<PublishStep />)

  const heading = screen.getByRole('heading', { level: 1, name: 'Ready to publish?' })
  await waitFor(() => expect(document.activeElement).toBe(heading))
})
