import { useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { forgetPublishedDrafts, markDraftPublished } from '@/compositions/drafts/published-drafts'
import { DraftScope } from '@/compositions/editor/DraftScope'
import {
  type Draft,
  TextEditorProvider,
  useDraftReadOnly,
  usePublishLocks,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import type { DraftSession, DraftStore } from '@/compositions/editor/draft-store'
import type { PublishLocks } from '@/compositions/editor/publish-lock'
import type { ImageUploadDeps } from '@/compositions/editor/session-images'
import { UploadCallError } from '@/lib/uploads/session'

import { createFakeSaving } from '../../../../test/draft-saving'
import { DRAFT_LIST_KEY } from '../../../../test/drafts-key'
import { DraftProbe, createStoreProbe, draftCopy, readDraft } from '../../../../test/editor'
import { mockNextNavigation, router, setNavigation } from '../../../../test/next-navigation'
import { type TestTRPC, createTestTRPC } from '../../../../test/trpc'
import { controlledTransport, imageFile, stubPreviews } from '../../../../test/uploads'
import { CreatorAppBar } from '../CreatorAppBar'
import { CreatePrimaryButton } from '../create-primary-button'
import { CreatorMain } from '../main'
import { PostComposerField } from '../post-composer/field'
import { PostComposerPlate } from '../post-composer/plate'
import { PublishProblemSummary } from './PublishProblemSummary'
import { UPLOAD_FAILED_TEXT } from './problem-copy'
import { PublishRequestProvider } from './request'
import { PublishStep } from './step'

vi.mock('next/navigation', () => mockNextNavigation())
// The real dialog is a Radix portal; only that it asks, and what it says, matter here.
vi.mock('../confirm-post-dialog', () => ({
  ConfirmPostDialog: ({
    open,
    onConfirm,
    confirmLabel,
  }: {
    open: boolean
    onConfirm: () => void
    confirmLabel: string
  }) =>
    open ? (
      <button type="button" onClick={onConfirm}>
        Confirm {confirmLabel}
      </button>
    ) : null,
}))

const ID = '01JF000000000000000000000A'
const ANSWER = {
  status: 'published',
  post: { id: '01JFPOST00000000000000000A', type: 'post', slug: null },
  username: 'ada',
}
const POST_HREF = `/ada/${ANSWER.post.id}`
const words = (text: string) => [{ type: 'p', children: [{ text }] }]

let topbar: HTMLElement
beforeEach(() => {
  // The fake saving settles the queue's timers after each answer; time still runs for `waitFor`.
  vi.useFakeTimers({ shouldAdvanceTime: true })
  topbar = document.createElement('div')
  topbar.id = 'topbar'
  document.body.append(topbar)
  setNavigation({ pathname: `/create/${ID}` })
})
afterEach(() => {
  vi.useRealTimers()
  topbar.remove()
  forgetPublishedDrafts()
})

/** Writes to the scope's draft the way the editors do, and says whether they are read-only. */
function EditProbe() {
  const { updateDraft, setContent } = useTextEditor()
  const readOnly = useDraftReadOnly()
  return (
    <div data-testid="edit" data-read-only={readOnly}>
      <button type="button" onClick={() => updateDraft({ title: 'Changed' })}>
        Change the title
      </button>
      <button type="button" onClick={() => setContent(words('Just typed'))}>
        Type
      </button>
    </div>
  )
}

interface PageOptions {
  /** Whether the page's surfaces are there; `false` is a page that has gone */
  page?: boolean
  composer?: boolean
}

function renderPublish(
  draft: Partial<Draft>,
  options: PageOptions = {},
  deps: { uploads?: () => ImageUploadDeps } = {},
) {
  const trpc = createTestTRPC()
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  const initial = draftCopy({ type: 'post', ...draft })

  const tree = ({ page = true, composer = false }: PageOptions) => (
    <TextEditorProvider uploads={deps.uploads}>
      <StoreProbe />
      <PublishRequestProvider>
        <DraftScope draftId={ID} initial={initial} page>
          {page ? (
            <>
              <CreatorAppBar />
              <CreatePrimaryButton />
              {/* As on the page: with the composer there, the body's problems show under it. */}
              <PublishProblemSummary
                fields={
                  composer ? ['author', 'space', 'media'] : ['author', 'space', 'media', 'body']
                }
              />
              <EditProbe />
              {composer ? (
                <PostComposerPlate>
                  <PostComposerField />
                </PostComposerPlate>
              ) : null}
            </>
          ) : null}
          <DraftProbe />
        </DraftScope>
      </PublishRequestProvider>
    </TextEditorProvider>
  )

  const view = render(tree(options), { wrapper: trpc.wrapper })
  const store: DraftStore = heldStore()
  store.enableSaving(fake.saving)
  const dropped = vi.fn()
  store.onDrop(dropped)

  return {
    trpc,
    fake,
    store,
    dropped,
    rerender: (next: PageOptions) => view.rerender(tree(next)),
    unmount: view.unmount,
  }
}

const pagePost = () => screen.getAllByRole('button', { name: /^(Post|Publishing…)$/ })
const pageButton = () => {
  const button = pagePost().find((item) => !topbar.contains(item))
  if (!button) throw new Error('No page button')
  return button
}
const barButton = () => within(topbar).getByRole('button', { name: /^(Post|Publishing…)$/ })
const announcer = () =>
  document.querySelector('[data-component="publish-announcer"]')?.textContent ?? ''
const draftShown = () => readDraft(screen.getByTestId('draft'))
const publishCalls = (trpc: TestTRPC) => trpc.callsTo('post.publish')

async function confirmFrom(button: HTMLElement) {
  fireEvent.click(button)
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm Post' }))
}

test('two presses on two surfaces are one publish: one request, both say Publishing…', async () => {
  const { trpc } = renderPublish({ body: words('Hello') })

  fireEvent.click(pageButton())
  fireEvent.click(barButton())
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm Post' }))

  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  expect(publishCalls(trpc)[0]?.input).toEqual({ draftId: ID, revision: 1 })
  for (const button of [pageButton(), barButton()]) {
    expect(button.textContent).toBe('Publishing…')
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect((button as HTMLButtonElement).disabled).toBe(true)
  }
  expect(announcer()).toBe('Publishing…')

  // A press that reaches the publish anyway (the button is disabled) asks nothing more.
  fireEvent.click(barButton())
  fireEvent.click(pageButton())
  expect(screen.queryByRole('button', { name: 'Confirm Post' })).toBeNull()
  await act(() => Promise.resolve())
  expect(publishCalls(trpc)).toHaveLength(1)
})

test('while publishing nothing that is saved can change from this tab, and the editors are read-only', async () => {
  const { trpc, fake } = renderPublish({ title: '', body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  expect(screen.getByTestId('edit').getAttribute('data-read-only')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Change the title' }))
  fireEvent.click(screen.getByRole('button', { name: 'Type' }))

  expect(draftShown().title).toBe('')
  expect(draftShown().body).toEqual(words('Hello'))
  expect(fake.calls).toHaveLength(0)
})

test('publishing inside the autosave delay publishes the text just typed', async () => {
  const { trpc, fake } = renderPublish({ body: words('Hello') })

  fireEvent.click(screen.getByRole('button', { name: 'Type' }))
  await confirmFrom(pageButton())

  // The last save goes first, with the text, and the request waits for its answer.
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  expect(JSON.stringify(fake.calls[0]?.request.changes)).toContain('Just typed')
  expect(publishCalls(trpc)).toHaveLength(0)

  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(fake.applied(save.request)))

  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  expect(publishCalls(trpc)[0]?.input).toEqual({ draftId: ID, revision: 2 })
})

test('the local check refuses with no save and no request, beside its field, and takes focus there', async () => {
  const { trpc, fake } = renderPublish({ body: words('   ') })

  fireEvent.click(pageButton())

  const summary = document.querySelector('[data-component="publish-problem-summary"]')
  expect(summary?.textContent).toContain('Write something or add an image.')
  expect(document.activeElement).toBe(summary)
  expect(announcer()).toBe('This can’t be published yet: one thing needs fixing.')
  expect(screen.queryByRole('button', { name: 'Confirm Post' })).toBeNull()
  await act(() => Promise.resolve())
  expect(fake.calls).toHaveLength(0)
  expect(publishCalls(trpc)).toHaveLength(0)
  expect(screen.getByTestId('edit').getAttribute('data-read-only')).toBe('false')
})

test('a refusal of the body shows under the composer, tied to it, and focus goes into it', async () => {
  const { trpc } = renderPublish({ body: words('Hello') }, { composer: true })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  act(() =>
    publishCalls(trpc)[0]?.reject('refused', {
      reason: 'post-not-publishable',
      problems: [{ field: 'body', reason: 'body-link-invalid' }],
    }),
  )

  const text = await screen.findByText(/A link’s address can’t be used/)
  const editable = document.querySelector('[contenteditable="true"]')
  expect(editable?.getAttribute('aria-invalid')).toBe('true')
  expect(editable?.getAttribute('aria-describedby')).toBe(text.parentElement?.id)
  await waitFor(() => expect(editable?.contains(document.activeElement)).toBe(true))
  // The publish let go: the post can be fixed and published again.
  expect(pageButton().textContent).toBe('Post')
  expect(screen.getByTestId('edit').getAttribute('data-read-only')).toBe('false')
})

test('an article switched to Post is refused as a post, and nothing of it is dropped', async () => {
  const article = [
    { type: 'h1', children: [{ text: 'The article it was' }] },
    { type: 'p', children: [{ text: 'Its first words' }] },
  ]
  const { trpc, fake } = renderPublish({ body: article }, { composer: true })

  fireEvent.click(pageButton())

  // The local check refuses beside the composer: no save, no request, no confirm.
  await screen.findByText(/still holds content from the article editor/)
  expect(screen.queryByRole('button', { name: 'Confirm Post' })).toBeNull()
  expect(fake.calls).toHaveLength(0)
  expect(publishCalls(trpc)).toHaveLength(0)
  expect(JSON.stringify(draftShown().body)).toContain('The article it was')
})

describe('publish waits for the uploads, through the real provider', () => {
  let previews: ReturnType<typeof stubPreviews>
  beforeEach(() => {
    previews = stubPreviews()
  })
  afterEach(() => previews.restore())

  /** A post with words and one picture uploading, through the provider's own upload wiring */
  async function withUpload() {
    const uploads = controlledTransport()
    const context = renderPublish({ body: words('Hello') }, {}, { uploads: uploads.deps })
    const session = context.store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    const uploadId = images.add(imageFile())
    act(() => session.updateDraft({ media: [{ uploadId }] }))
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
    return { ...context, uploads, uploadId }
  }

  test('with an upload in flight, nothing is published until it is stored', async () => {
    const { trpc, fake, uploads } = await withUpload()

    await confirmFrom(pageButton())
    await act(() => Promise.resolve())
    expect(publishCalls(trpc)).toHaveLength(0)

    act(() => uploads.finishPut(1))
    act(() => uploads.confirm(1))
    // The last save carries the stored picture, then the request goes.
    await waitFor(() => expect(fake.calls.length).toBeGreaterThan(0))
    const save = fake.calls.at(-1)
    if (!save) throw new Error('No save')
    expect(save.request.changes.media).toEqual(['asset-1'])
    await act(() => save.answer(fake.applied(save.request)))
    await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  })

  test('with a failed upload, it says so and sends nothing', async () => {
    const { trpc, uploads } = await withUpload()
    act(() => uploads.finishPut(1))
    act(() =>
      uploads.refuse(
        1,
        new UploadCallError({ kind: 'refused', reason: 'asset-too-many-pixels', status: 422 }),
      ),
    )
    await act(() => Promise.resolve())

    await confirmFrom(pageButton())
    await screen.findAllByText(UPLOAD_FAILED_TEXT)
    expect(publishCalls(trpc)).toHaveLength(0)
  })
})

test('a success drops the draft, removes its row, and goes to the post; read-only until then', async () => {
  const { trpc, dropped } = renderPublish({ body: words('Hello') })
  trpc.queryClient.setQueryData(DRAFT_LIST_KEY, [{ id: ID }, { id: 'other' }])
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  act(() => publishCalls(trpc)[0]?.resolve(ANSWER))

  await waitFor(() => expect(dropped).toHaveBeenCalledWith(ID))
  expect(trpc.queryClient.getQueryData(DRAFT_LIST_KEY)).toEqual([{ id: 'other' }])
  expect(announcer()).toBe('Published.')
  // The lock stays on: nothing is typed into a draft that is now a post.
  expect(screen.getByTestId('edit').getAttribute('data-read-only')).toBe('true')
})

test('the editor and the publish step of a published draft go to the post, while mounted and on render', async () => {
  const { trpc, rerender } = renderPublish({ body: words('Hello') })
  rerender({ page: true })
  const tree = render(
    <TextEditorProvider>
      <PublishRequestProvider>
        <DraftScope draftId={ID} initial={draftCopy({ type: 'article', body: words('x') })} page>
          <div data-testid="pages">
            <CreatorMain />
            <PublishStep />
          </div>
        </DraftScope>
      </PublishRequestProvider>
    </TextEditorProvider>,
    { wrapper: createTestTRPC().wrapper },
  )
  expect(router.replace).not.toHaveBeenCalled()
  expect(within(tree.getByTestId('pages')).getByText('Ready to publish?')).toBeTruthy()

  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  act(() => publishCalls(trpc)[0]?.resolve(ANSWER))

  // While mounted: the mark sends the pages on.
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(POST_HREF))
  expect(tree.getByTestId('pages').innerHTML).toBe('')
  tree.unmount()
})

test('Back to a published draft’s editor or publish step goes to the post', () => {
  markDraftPublished(ID, POST_HREF)

  for (const Page of [CreatorMain, PublishStep]) {
    router.replace.mockClear()
    const view = render(
      <TextEditorProvider>
        <PublishRequestProvider>
          <DraftScope draftId={ID} initial={draftCopy({ type: 'article', body: words('x') })} page>
            <div data-testid="page">
              <Page />
            </div>
          </DraftScope>
        </PublishRequestProvider>
      </TextEditorProvider>,
      { wrapper: createTestTRPC().wrapper },
    )

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(POST_HREF)
    expect(view.getByTestId('page').innerHTML).toBe('')
    view.unmount()
  }
})

test('the page goes before the answer: a late success still drops the draft, with no navigation', async () => {
  const { trpc, dropped, rerender } = renderPublish({ body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  rerender({ page: false })
  act(() => publishCalls(trpc)[0]?.resolve(ANSWER))

  await waitFor(() => expect(dropped).toHaveBeenCalledWith(ID))
  expect(router.replace).not.toHaveBeenCalled()
})

test('the page goes before the answer: no answer resumes saving', async () => {
  const { trpc, fake, store, dropped, rerender } = renderPublish({ body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  rerender({ page: false })
  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))

  // Saving goes on: an edit is saved again, and the draft is not locked any more.
  const session = store.get(ID)
  if (!session) throw new Error('The session was dropped')
  await waitFor(() => {
    session.updateDraft({ title: 'After' })
    expect(session.getSnapshot().draft.title).toBe('After')
  })
  void session.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  expect(dropped).not.toHaveBeenCalled()
})

test('no answer says a retry is safe, and the next publish asks again', async () => {
  const { trpc } = renderPublish({ body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))

  await waitFor(() => expect(announcer()).toMatch(/it won’t publish twice/))
  expect(document.querySelector('[data-component="publish-problem-summary"]')?.textContent).toMatch(
    /it won’t publish twice/,
  )
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(2))
  expect(publishCalls(trpc)[1]?.input).toEqual(publishCalls(trpc)[0]?.input)
})

test('saves that are failing: nothing is published, and the page says the changes could not be saved', async () => {
  const { trpc, fake } = renderPublish({ body: words('Hello') })
  fireEvent.click(screen.getByRole('button', { name: 'Type' }))
  await confirmFrom(pageButton())
  await waitFor(() => expect(fake.calls).toHaveLength(1))

  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer({ kind: 'refused', reason: 'draft-too-large' }))

  await waitFor(() => expect(announcer()).toMatch(/nothing was published/))
  expect(publishCalls(trpc)).toHaveLength(0)
  expect(pageButton().textContent).toBe('Post')
})

test('on the publish step, every field is disabled while the draft is being published', () => {
  const held: { current: { locks: PublishLocks; session: DraftSession } | null } = { current: null }
  function LockProbe() {
    const locks = usePublishLocks()
    const { session } = useTextEditor()
    useEffect(() => {
      held.current = { locks, session }
    }, [locks, session])
    return null
  }
  const view = render(
    <TextEditorProvider>
      <PublishRequestProvider>
        <DraftScope draftId={ID} initial={draftCopy({ type: 'article', body: words('x') })} page>
          <PublishStep />
          <LockProbe />
        </DraftScope>
      </PublishRequestProvider>
    </TextEditorProvider>,
    { wrapper: createTestTRPC().wrapper },
  )
  const fieldset = view.container.querySelector('fieldset')
  expect(fieldset?.disabled).toBe(false)

  act(() => {
    held.current?.locks.lock(held.current.session)
  })

  expect(fieldset?.disabled).toBe(true)
  expect(screen.getByLabelText('Add a tag').matches(':disabled')).toBe(true)
})
