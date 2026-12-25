// Where the conflict dialog (#72) sends focus once a choice replaced the draft: into the remounted
// editor on the editor page, to the heading on the publish step.
import { type ReactNode, useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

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
import { FOCUS_COMPOSER_END } from './post-composer/focus-end'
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
}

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

test('on the editor page, the saved copy is a new editor with its text, and focus goes into it', async () => {
  setNavigation({ pathname: `/create/${ID}` })
  await chooseSavedCopyOn(<PostCreator />)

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
  // (`editor.tf.focus({ edge: 'end' })`; jsdom does not keep Slate's selection through a focus).
  const asked = dispatched.mock.calls.findIndex(([event]) => event.type === FOCUS_COMPOSER_END)
  expect(asked).toBeGreaterThan(-1)
  expect(dispatched.mock.results[asked]?.value).toBe(false)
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

test('on the publish step, focus goes to its heading', async () => {
  setNavigation({ pathname: `/create/${ID}/publish` })
  await chooseSavedCopyOn(<PublishStep />)

  const heading = screen.getByRole('heading', { level: 1, name: 'Ready to publish?' })
  await waitFor(() => expect(document.activeElement).toBe(heading))
})
