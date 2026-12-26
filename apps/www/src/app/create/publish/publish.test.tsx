import { type ReactNode, useEffect } from 'react'

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { type PlateEditor, useEditorRef } from 'platejs/react'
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
import { type PublishUploads, PublishUploadsContext } from '@/compositions/editor/publish-uploads'
import type { ImageUploadDeps } from '@/compositions/editor/session-images'
import { UploadCallError } from '@/lib/uploads/session'

import { conflictWith, savedCopy } from '../../../../test/draft-conflict'
import { createFakeSaving } from '../../../../test/draft-saving'
import { DRAFT_LIST_KEY } from '../../../../test/drafts-key'
import { DraftProbe, createStoreProbe, draftCopy, readDraft } from '../../../../test/editor'
import { mockNextNavigation, router, setNavigation } from '../../../../test/next-navigation'
import { SERVER_SPACES } from '../../../../test/spaces'
import { SPACE_LIST_KEY } from '../../../../test/spaces-key'
import { type TestTRPC, createTestTRPC } from '../../../../test/trpc'
import { controlledTransport, imageFile, stubPreviews } from '../../../../test/uploads'
import { CreatorAppBar } from '../CreatorAppBar'
import { CreatePrimaryButton } from '../create-primary-button'
import { CreatorMain } from '../main'
import { PostComposerField } from '../post-composer/field'
import { PostComposerPlate } from '../post-composer/plate'
import { PublishProblemSummary } from './PublishProblemSummary'
import { PublishSpaceField } from './PublishSpaceField'
import { IMAGE_UPLOADING_TEXT, UPLOAD_FAILED_TEXT, uploadFailedText } from './problem-copy'
import { PUBLISH_CONFLICT_LOADED } from './publish-conflict'
import { publishNotice } from './publish-notice'
import {
  CONFIRM_SCHEDULED_TEXT,
  CONFIRM_TEXT,
  PublishRequestProvider,
  usePublishRequest,
} from './request'
import { PUBLISH_UPLOADS_TIMEOUT_MS } from './run-publish'
import { PublishStep } from './step'

vi.mock('next/navigation', () => mockNextNavigation())
/** How long the stand-in's close takes before it gives focus back, as the real dialog's exit */
const CONFIRM_EXIT_MS = 200
/** How long the swipe form's closed sheet stays in the page after its exit, as Silk's view does */
const SHEET_LINGER_MS = 1_000
/** Which form the stand-in takes: set per test, `float` by default */
const confirmForm: { current: 'float' | 'swipe' } = vi.hoisted(() => ({ current: 'float' }))
// The real dialog is a Radix portal or a Silk sheet; what it says, that it asks, and how its close
// gives focus back matter here. Like app-dialog, the stand-in gives focus back to what had it when it
// opened, once its exit is over, unless `onCloseAutoFocus` prevents that. In the float form a
// focus() during the exit lands. In the swipe form the sheet holds focus while it travels out: it
// takes focus as its close begins and takes it back from anything outside it, until the exit is
// over; then it gives focus back, and stays in the page a while longer.
vi.mock('../confirm-post-dialog', async () => {
  const { useEffect, useLayoutEffect, useRef, useState } = await import('react')
  return {
    ConfirmPostDialog: function ConfirmStandIn({
      open,
      onOpenChange,
      onConfirm,
      onCloseAutoFocus,
      description,
      confirmLabel,
    }: {
      open: boolean
      onOpenChange: (open: boolean) => void
      onConfirm: () => void
      onCloseAutoFocus?: (event: Event) => void
      description: string
      confirmLabel: string
    }) {
      const returnToRef = useRef<Element | null>(null)
      const wasOpenRef = useRef(false)
      const sheetRef = useRef<HTMLDivElement | null>(null)
      /** Whether the sheet still holds focus: let go as its exit ends, before it gives focus back */
      const holdingRef = useRef(false)
      const [sheet, setSheet] = useState<'holding' | 'lingering' | null>(null)
      useLayoutEffect(() => {
        if (open && !wasOpenRef.current) returnToRef.current = document.activeElement
      }, [open])
      useEffect(() => {
        if (open) {
          wasOpenRef.current = true
          return
        }
        if (!wasOpenRef.current) return
        wasOpenRef.current = false
        const previous = returnToRef.current
        returnToRef.current = null
        const swipe = confirmForm.current === 'swipe'
        if (swipe) {
          holdingRef.current = true
          setSheet('holding')
        }
        const exit = setTimeout(() => {
          holdingRef.current = false
          if (swipe) setSheet('lingering')
          const event = new Event('closeautofocus', { cancelable: true })
          onCloseAutoFocus?.(event)
          if (event.defaultPrevented) return
          if (
            previous instanceof HTMLElement &&
            previous.isConnected &&
            previous !== document.body
          ) {
            previous.focus()
          }
        }, CONFIRM_EXIT_MS)
        const linger = setTimeout(() => setSheet(null), CONFIRM_EXIT_MS + SHEET_LINGER_MS)
        return () => {
          clearTimeout(exit)
          clearTimeout(linger)
        }
        // Only a change of `open` starts the close.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [open])
      // The swipe form's hold: focus inside the sheet while it travels out.
      useEffect(() => {
        if (sheet !== 'holding') return
        const element = sheetRef.current
        element?.focus()
        const hold = (event: FocusEvent) => {
          if (!holdingRef.current) return
          if (element && !element.contains(event.target as Node)) element.focus()
        }
        document.addEventListener('focusin', hold)
        return () => document.removeEventListener('focusin', hold)
      }, [sheet])
      if (open) {
        return (
          <div>
            <p data-testid="confirm-description">{description}</p>
            <button type="button" onClick={() => onOpenChange(false)}>
              Cancel the confirmation
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false)
                onConfirm()
              }}
            >
              Confirm {confirmLabel}
            </button>
          </div>
        )
      }
      return sheet ? (
        <div ref={sheetRef} role="dialog" aria-label="The closing sheet" tabIndex={-1} />
      ) : null
    },
  }
})

const ID = '01JF000000000000000000000A'
/** Another draft held in the same store, for what one draft's events must not do to another's view */
const OTHER = '01JF000000000000000000000B'
const ANSWER = {
  status: 'published',
  post: { id: '01JFPOST00000000000000000A', type: 'post', slug: null },
  username: 'ada',
}
const POST_HREF = `/ada/${ANSWER.post.id}`
const words = (text: string) => [{ type: 'p', children: [{ text }] }]

let topbar: HTMLElement
beforeEach(() => {
  confirmForm.current = 'float'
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
  const { requestPublish } = usePublishRequest()
  const readOnly = useDraftReadOnly()
  return (
    <div data-testid="edit" data-read-only={readOnly}>
      <button type="button" onClick={requestPublish}>
        Request publish
      </button>
      <button type="button" onClick={() => updateDraft({ spaceId: '01JF0000000000000000SPACE1' })}>
        Choose a space
      </button>
      <button type="button" onClick={() => updateDraft({ type: 'article' })}>
        Make it an article
      </button>
      <button type="button" onClick={() => updateDraft({ type: 'post' })}>
        Make it a post
      </button>
      <button type="button" onClick={() => setContent(words(''))}>
        Empty the body
      </button>
      <button type="button" onClick={() => updateDraft({ title: 'Changed' })}>
        Change the title
      </button>
      <button type="button" onClick={() => setContent(words('Just typed'))}>
        Type
      </button>
    </div>
  )
}

/** The second draft's publish, while its scope is the page's (`otherIsPage`) */
function OtherPublishProbe() {
  const { requestPublish } = usePublishRequest()
  return (
    <button type="button" onClick={requestPublish}>
      Request publish of the other draft
    </button>
  )
}

/** Holds the composer's Plate editor, to type into it as the author does. */
const composer: { editor: PlateEditor | null } = { editor: null }
function ComposerProbe() {
  const editor = useEditorRef()
  useEffect(() => {
    composer.editor = editor
  }, [editor])
  return null
}

interface PageOptions {
  /** Whether the page's surfaces are there; `false` is a page that has gone */
  page?: boolean
  composer?: boolean
  /** The publish step's space field, as on an article's step */
  space?: boolean
  /** The second draft's scope is the page's: its publish is the one requested */
  otherIsPage?: boolean
}

interface SetupOptions extends PageOptions {
  uploads?: PublishUploads
  /** What image uploads are sent with, through the real provider: see `test/uploads.ts` */
  imageUploads?: () => ImageUploadDeps
  /** A second draft (`OTHER`) in the same store */
  other?: boolean
  /** Whether the browser is online when the page renders */
  online?: boolean
}

function UploadsFor({ uploads, children }: { uploads?: PublishUploads; children: ReactNode }) {
  return uploads ? (
    <PublishUploadsContext value={uploads}>{children}</PublishUploadsContext>
  ) : (
    children
  )
}

/** A short post with a change typed while the browser is offline. */
function renderPublishOffline() {
  const setup = renderPublish({ body: words('Hello') }, { online: false })
  fireEvent.click(screen.getByRole('button', { name: 'Type' }))
  return setup
}

function renderPublish(draft: Partial<Draft>, options: SetupOptions = {}) {
  const trpc = createTestTRPC()
  const fake = createFakeSaving({ online: options.online })
  const { StoreProbe, heldStore } = createStoreProbe()
  const initial = draftCopy({ type: 'post', ...draft })

  const tree = ({
    page = true,
    composer = false,
    space = options.space,
    otherIsPage = false,
  }: PageOptions) => (
    <TextEditorProvider uploads={options.imageUploads}>
      <StoreProbe />
      <UploadsFor uploads={options.uploads}>
        <PublishRequestProvider>
          <DraftScope draftId={ID} initial={initial} page={!otherIsPage}>
            {page ? (
              <>
                <CreatorAppBar />
                <CreatePrimaryButton />
                {/* As on the page: with the composer there, the body's problems show under it;
                    with the space field there, the space's show beside it, as on the step. */}
                <PublishProblemSummary
                  fields={(composer
                    ? (['author', 'space', 'media'] as const)
                    : (['author', 'space', 'media', 'body'] as const)
                  ).filter((field) => !(space && field === 'space'))}
                />
                <EditProbe />
                {space ? <PublishSpaceField /> : null}
                {composer ? (
                  <PostComposerPlate>
                    <PostComposerField />
                    <ComposerProbe />
                  </PostComposerPlate>
                ) : null}
              </>
            ) : null}
            <DraftProbe />
          </DraftScope>
          {options.other ? (
            <DraftScope
              draftId={OTHER}
              initial={draftCopy({ type: 'post', body: words('Other') })}
              page={otherIsPage}
            >
              <OtherPublishProbe />
            </DraftScope>
          ) : null}
        </PublishRequestProvider>
      </UploadsFor>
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
    goOnline: fake.goOnline,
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
const summary = () => screen.queryByRole('region', { name: 'Why this wasn’t published' })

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
  // After the text, where the author goes on writing (`edge: 'endEditor'`).
  const editor = composer.editor
  if (!editor) throw new Error('No composer')
  expect(editor.selection?.anchor).toEqual(editor.api.end([]))
  // The publish let go: the post can be fixed and published again.
  expect(pageButton().textContent).toBe('Post')
  expect(screen.getByTestId('edit').getAttribute('data-read-only')).toBe('false')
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
    const context = renderPublish({ body: words('Hello') }, { imageUploads: uploads.deps })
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

  test('a post of only a picture on its way is not refused as empty: it waits, then publishes', async () => {
    const uploads = controlledTransport()
    const { trpc, fake, store } = renderPublish({ body: [] }, { imageUploads: uploads.deps })
    const session = store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    const uploadId = images.add(imageFile())
    act(() => session.updateDraft({ media: [{ uploadId }] }))
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))

    // The press counts the upload: the confirmation opens.
    await confirmFrom(pageButton())
    await act(() => Promise.resolve())
    expect(publishCalls(trpc)).toHaveLength(0)

    act(() => uploads.finishPut(1))
    act(() => uploads.confirm(1))
    await waitFor(() => expect(fake.calls.length).toBeGreaterThan(0))
    const save = fake.calls.at(-1)
    if (!save) throw new Error('No save')
    await act(() => save.answer(fake.applied(save.request)))
    // The run's own check counts it too, and sends the request.
    await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  })

  test('a picture on its way counts toward the ten at the press', async () => {
    const uploads = controlledTransport()
    const stored = Array.from({ length: 10 }, (_, index) => ({
      assetId: `01JFSTORED${String(index).padStart(16, '0')}`,
    }))
    const { trpc, fake, store } = renderPublish(
      { body: words('Hello'), media: stored },
      { imageUploads: uploads.deps },
    )
    const session = store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    const uploadId = images.add(imageFile())
    act(() => session.updateDraft({ media: [...stored, { uploadId }] }))

    fireEvent.click(pageButton())
    await screen.findAllByText('A post can have up to 10 images.')
    expect(screen.queryByRole('button', { name: 'Confirm Post' })).toBeNull()
    expect(fake.calls.filter((call) => call.request.changes.media !== undefined)).toHaveLength(0)
    expect(publishCalls(trpc)).toHaveLength(0)
  })

  // The texts about images say what the uploads are doing: they follow the uploads, not the values.
  const pageText = (text: string) =>
    screen
      .queryAllByText(text)
      .filter((element) => !element.closest('[data-component="publish-announcer"]'))
  const refusedFile = () =>
    new UploadCallError({ kind: 'refused', reason: 'asset-too-many-pixels', status: 422 })

  /** Publish pressed with the gallery's upload refused, for good or so that Retry can help */
  async function publishWithFailed(failure: 'refused' | 'retryable') {
    const context = await withUpload()
    if (failure === 'refused') {
      act(() => context.uploads.finishPut(1))
      act(() => context.uploads.refuse(1, refusedFile()))
    } else {
      act(() => context.uploads.finishPut(1))
      act(() =>
        context.uploads.refuse(
          1,
          new UploadCallError({ kind: 'refused', reason: 'asset-processing-timeout', status: 422 }),
        ),
      )
    }
    await act(() => Promise.resolve())
    await confirmFrom(pageButton())
    await waitFor(() => expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(1))
    const session = context.store.get(ID)
    if (!session) throw new Error('expected the session')
    return { ...context, session }
  }

  test('the uploading notice goes once the upload is ready, with nothing said', async () => {
    const { trpc, uploads } = await withUpload()
    await confirmFrom(pageButton())
    await act(() => vi.advanceTimersByTimeAsync(PUBLISH_UPLOADS_TIMEOUT_MS))
    await waitFor(() => expect(pageText(IMAGE_UPLOADING_TEXT)).toHaveLength(1))
    const said = announcer()

    act(() => uploads.finishPut(1))
    act(() => uploads.confirm(1))
    await waitFor(() => expect(pageText(IMAGE_UPLOADING_TEXT)).toHaveLength(0))
    expect(announcer()).toBe(said)
    expect(publishCalls(trpc)).toHaveLength(0)
  })

  test('the failed text goes when the image is removed, and does not come back by itself', async () => {
    const { session, uploadId } = await publishWithFailed('refused')

    act(() => session.updateDraft({ media: [] }))
    await waitFor(() => expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(0))

    // The same failed upload shown again: the next press checks it, not the page by itself.
    act(() => session.updateDraft({ media: [{ uploadId }] }))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(0)
  })

  test('the failed text goes when a Retry succeeds', async () => {
    const { session, uploads, uploadId } = await publishWithFailed('retryable')

    act(() => session.images?.retry(uploadId))
    await waitFor(() => expect(uploads.calls.put.mock.calls.length).toBeGreaterThan(1))
    // Still on its way: still not in the draft.
    expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(1)
    const n = uploads.calls.put.mock.calls.length
    act(() => uploads.finishPut(n))
    act(() => uploads.confirm(n))
    await waitFor(() => expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(0))
  })

  test('the failed text of another field stays when one field is fixed', async () => {
    const uploads = controlledTransport()
    const context = renderPublish(
      {
        type: 'article',
        title: 'An article',
        spaceId: '01JF0000000000000000SPACE1',
        body: words('Hello'),
      },
      { imageUploads: uploads.deps },
    )
    const session = context.store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    const cover = images.add(imageFile())
    const inBody = images.add(imageFile())
    act(() => {
      session.updateDraft({ cover: { uploadId: cover, replaces: null } })
      session.setContent([
        ...words('Hello'),
        { type: 'img', id: 'n1', uploadId: inBody, children: [{ text: '' }] },
      ])
    })
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(2))
    for (const n of [1, 2]) {
      act(() => uploads.finishPut(n))
      act(() => uploads.refuse(n, refusedFile()))
    }
    await act(() => Promise.resolve())
    fireEvent.click(screen.getByRole('button', { name: 'Request publish' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Confirm/ }))
    // The page shows no cover: the body's text is in the summary.
    const bodyText = uploadFailedText('body', 'article')
    await waitFor(() => expect(pageText(bodyText)).toHaveLength(1))

    // The cover's failed picture removed: the body's text stays.
    act(() => session.updateDraft({ cover: null }))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(pageText(bodyText)).toHaveLength(1)

    act(() => session.setContent(words('Hello')))
    await waitFor(() => expect(pageText(bodyText)).toHaveLength(0))
  })

  test('a publish that could not save keeps its notice on a draft with images, none on its way', async () => {
    const uploads = controlledTransport()
    const { trpc, fake, store } = renderPublish(
      { body: words('Hello'), media: [{ assetId: '01JFSTORED0000000000000000' }] },
      { imageUploads: uploads.deps },
    )
    const session = store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    // The session's images are live (an upload added and canceled), and none is on its way.
    act(() => images.cancel(images.add(imageFile())))
    expect(session.uploadState()).toEqual({ onTheWay: false, unready: [] })

    fireEvent.click(screen.getByRole('button', { name: 'Type' }))
    await confirmFrom(pageButton())
    await waitFor(() => expect(fake.calls).toHaveLength(1))
    const save = fake.calls[0]
    if (!save) throw new Error('No save')
    await act(() => save.answer({ kind: 'refused', reason: 'draft-too-large' }))
    await waitFor(() => expect(summary()?.textContent).toMatch(/nothing was published/))

    // The images change, and none is on its way: the notice is not about them, and stays.
    act(() => images.cancel(images.add(imageFile())))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(summary()?.textContent).toMatch(/nothing was published/)
    expect(publishCalls(trpc)).toHaveLength(0)
  })

  test('an article whose only failed upload is in the body says so in the live region', async () => {
    const uploads = controlledTransport()
    const context = renderPublish(
      {
        type: 'article',
        title: 'An article',
        spaceId: '01JF0000000000000000SPACE1',
        body: words('Hello'),
      },
      { imageUploads: uploads.deps },
    )
    const session = context.store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    const inBody = images.add(imageFile())
    act(() =>
      session.setContent([
        ...words('Hello'),
        { type: 'img', id: 'n1', uploadId: inBody, children: [{ text: '' }] },
      ]),
    )
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(1))
    act(() => uploads.finishPut(1))
    act(() => uploads.refuse(1, refusedFile()))
    await act(() => Promise.resolve())

    fireEvent.click(screen.getByRole('button', { name: 'Request publish' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Confirm/ }))
    await waitFor(() => expect(announcer()).toBe(uploadFailedText('body', 'article')))
    expect(uploadFailedText('body', 'article')).not.toBe(UPLOAD_FAILED_TEXT)
  })

  test('the texts following the uploads later leave focus where the author put it', async () => {
    const uploads = controlledTransport()
    const context = renderPublish(
      {
        type: 'article',
        title: 'An article',
        spaceId: '01JF0000000000000000SPACE1',
        body: words('Hello'),
      },
      { imageUploads: uploads.deps },
    )
    const session = context.store.get(ID)
    const images = session?.images
    if (!session || !images) throw new Error('expected the session and its images')
    const cover = images.add(imageFile())
    const inBody = images.add(imageFile())
    act(() => {
      session.updateDraft({ cover: { uploadId: cover, replaces: null } })
      session.setContent([
        ...words('Hello'),
        { type: 'img', id: 'n1', uploadId: inBody, children: [{ text: '' }] },
      ])
    })
    await waitFor(() => expect(uploads.calls.put).toHaveBeenCalledTimes(2))
    for (const n of [1, 2]) {
      act(() => uploads.finishPut(n))
      act(() => uploads.refuse(n, refusedFile()))
    }
    await act(() => Promise.resolve())
    fireEvent.click(screen.getByRole('button', { name: 'Request publish' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Confirm/ }))
    // The outcome moves focus once: to the summary, the page having no cover control.
    await waitFor(() => expect(document.activeElement).toBe(summary()))

    const elsewhere = screen.getByRole('button', { name: 'Change the title' })
    act(() => elsewhere.focus())
    // The cover's failed picture removed: the texts follow, and focus stays.
    act(() => session.updateDraft({ cover: null }))
    await waitFor(() => expect(session.uploadState()?.unready).toEqual(['body']))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(pageText(uploadFailedText('body', 'article'))).toHaveLength(1)
    expect(document.activeElement).toBe(elsewhere)
  })

  test('an outcome inside the confirmation’s close keeps focus: the close gives none back', async () => {
    const { uploads } = await withUpload()
    act(() => uploads.finishPut(1))
    act(() => uploads.refuse(1, refusedFile()))
    await act(() => Promise.resolve())

    // The author presses the page's Post: the confirmation will give focus back there.
    const trigger = pageButton()
    act(() => trigger.focus())
    await confirmFrom(trigger)
    // Decided here, before the close is over: the outcome moves focus first.
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
    expect(document.activeElement).toBe(summary())
  })

  const closingSheet = () => screen.queryByRole('dialog', { name: 'The closing sheet' })

  test('in the swipe form, an outcome inside the close has focus once the sheet has closed', async () => {
    confirmForm.current = 'swipe'
    const { uploads } = await withUpload()
    act(() => uploads.finishPut(1))
    act(() => uploads.refuse(1, refusedFile()))
    await act(() => Promise.resolve())

    const trigger = pageButton()
    act(() => trigger.focus())
    await confirmFrom(trigger)
    // The outcome asks for focus while the sheet travels out: the sheet keeps it.
    await waitFor(() => expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(1))
    expect(document.activeElement).toBe(closingSheet())

    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
    expect(document.activeElement).toBe(summary())
    // The sheet leaves the page later: focus stays.
    await act(() => vi.advanceTimersByTimeAsync(SHEET_LINGER_MS))
    expect(closingSheet()).toBeNull()
    expect(document.activeElement).toBe(summary())
  })

  test('in the swipe form, a target gone by the close leaves the close to give focus back', async () => {
    confirmForm.current = 'swipe'
    const { uploads, store } = await withUpload()
    act(() => uploads.finishPut(1))
    act(() => uploads.refuse(1, refusedFile()))
    await act(() => Promise.resolve())

    const trigger = pageButton()
    act(() => trigger.focus())
    await confirmFrom(trigger)
    await waitFor(() => expect(pageText(UPLOAD_FAILED_TEXT)).toHaveLength(1))
    // The failed picture removed while the sheet travels out: the summary has nothing to show.
    act(() => store.get(ID)?.updateDraft({ media: [] }))
    await waitFor(() => expect(summary()).toBeNull())

    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2 + SHEET_LINGER_MS))
    expect(document.activeElement).toBe(trigger)
  })

  test('in the float form, a target gone by the close leaves the close to give focus back', async () => {
    const { uploads, store } = await withUpload()
    act(() => uploads.finishPut(1))
    act(() => uploads.refuse(1, refusedFile()))
    await act(() => Promise.resolve())

    const trigger = pageButton()
    act(() => trigger.focus())
    await confirmFrom(trigger)
    // The outcome's focus lands at once, while the exit runs.
    await waitFor(() => expect(document.activeElement).toBe(summary()))
    // The failed picture removed before the exit is over: the summary leaves, and focus with it.
    act(() => store.get(ID)?.updateDraft({ media: [] }))
    await waitFor(() => expect(summary()).toBeNull())
    expect(document.activeElement).toBe(document.body)

    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
    expect(document.activeElement).toBe(trigger)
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

describe('a publish that meets a newer saved copy', () => {
  const latest = () =>
    savedCopy(ID, { revision: 3, type: 'post', title: '', body: words('Saved elsewhere') })

  async function publishIntoConflict() {
    const rendered = renderPublish({ body: words('Hello') })
    await confirmFrom(pageButton())
    await waitFor(() => expect(publishCalls(rendered.trpc)).toHaveLength(1))
    act(() => publishCalls(rendered.trpc)[0]?.reject('conflict', { reason: 'publish-conflict' }))
    await waitFor(() => expect(rendered.trpc.callsTo('draft.get')).toHaveLength(1))
    return rendered
  }

  test('with nothing unsaved, the saved copy is shown in place, and the next publish is at its revision', async () => {
    const { trpc } = await publishIntoConflict()
    expect(trpc.callsTo('draft.get')[0]?.input).toEqual({ id: ID })

    act(() => trpc.callsTo('draft.get')[0]?.resolve({ status: 'draft', draft: latest() }))

    await waitFor(() => expect(announcer()).toBe(PUBLISH_CONFLICT_LOADED))
    expect(JSON.parse(String(draftShown().body))).toEqual(words('Saved elsewhere'))
    // J1a: the copy came without its images' listing, so the page reads them again.
    await waitFor(() => expect(trpc.callsTo('asset.listForDraft')).toHaveLength(1))
    expect(trpc.callsTo('asset.listForDraft')[0]?.input).toEqual({ draftId: ID })
    expect(
      document.querySelector('[data-component="publish-problem-summary"]')?.textContent,
    ).toContain(PUBLISH_CONFLICT_LOADED)
    expect(pageButton().textContent).toBe('Post')

    await confirmFrom(pageButton())
    await waitFor(() => expect(publishCalls(trpc)).toHaveLength(2))
    expect(publishCalls(trpc)[1]?.input).toEqual({ draftId: ID, revision: 3 })
  })

  test('text typed while the saved copy is read is kept: the copy is not shown over it', async () => {
    const { trpc } = await publishIntoConflict()

    fireEvent.click(screen.getByRole('button', { name: 'Type' }))
    act(() => trpc.callsTo('draft.get')[0]?.resolve({ status: 'draft', draft: latest() }))

    await waitFor(() => expect(announcer()).toBe(publishNotice({ kind: 'conflict' })))
    expect(draftShown().body).toEqual(words('Just typed'))
  })

  test('a copy of another draft is not shown', async () => {
    const { trpc } = await publishIntoConflict()

    const other = savedCopy('01JF000000000000000000000B', { revision: 3, body: words('Another') })
    act(() => trpc.callsTo('draft.get')[0]?.resolve({ status: 'draft', draft: other }))

    await waitFor(() => expect(announcer()).toBe(publishNotice({ kind: 'conflict' })))
    expect(draftShown().body).toEqual(words('Hello'))
  })

  test('when the saved copy cannot be read, the draft stays as it was and the conflict is said', async () => {
    const { trpc } = await publishIntoConflict()

    act(() => trpc.callsTo('draft.get')[0]?.reject('Failed to fetch'))

    await waitFor(() => expect(announcer()).toBe(publishNotice({ kind: 'conflict' })))
    expect(draftShown().body).toEqual(words('Hello'))
  })
})

test('a save that stops with a conflict during publish lets go of the lock before it answers', async () => {
  const { fake } = renderPublish({ body: words('Hello') })
  fireEvent.click(screen.getByRole('button', { name: 'Type' }))
  await confirmFrom(pageButton())
  await waitFor(() => expect(fake.calls).toHaveLength(1))

  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(conflictWith(savedCopy(ID, { revision: 2, type: 'post' }))))

  const said = publishNotice({ kind: 'not-saved', why: 'stopped', stop: 'conflict' })
  await waitFor(() => expect(announcer()).toBe(said))
  // The conflict's choices refuse under the lock: it is gone by the time the page says why.
  expect(screen.getByTestId('edit').getAttribute('data-read-only')).toBe('false')
  expect(pageButton().textContent).toBe('Post')
})

test('N1: with saving stopped at a conflict, Post asks for the dialog again and says why, never silent', async () => {
  const { trpc, fake, store } = renderPublish({ body: words('Hello') })
  const session = store.get(ID)
  if (!session) throw new Error('No session')
  act(() => session.updateDraft({ title: 'Mine' }))
  void session.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(conflictWith(savedCopy(ID, { revision: 2, type: 'post' }))))
  expect(announcer()).toBe('')

  const wanted = vi.fn()
  window.addEventListener('hux:conflict-dialog-wanted', wanted)
  try {
    fireEvent.click(pageButton())
    fireEvent.click(barButton())
  } finally {
    window.removeEventListener('hux:conflict-dialog-wanted', wanted)
  }

  expect(wanted).toHaveBeenCalledTimes(2)
  const said = publishNotice({ kind: 'not-saved', why: 'stopped', stop: 'conflict' })
  expect(said).toBe('Nothing was published. Choose which version to keep, then publish.')
  await waitFor(() => expect(announcer()).toBe(said))
  // Where publish notices show, once: the summary beside the page holds it.
  expect(summary()?.textContent).toContain(said)
  expect(screen.queryByRole('button', { name: 'Confirm Post' })).toBeNull()
  expect(publishCalls(trpc)).toHaveLength(0)
})

test('p3: with saving stopped for another reason, Post asks for no conflict dialog and says nothing of choosing a version', async () => {
  const { fake, store } = renderPublish({ body: words('Hello') })
  const session = store.get(ID)
  if (!session) throw new Error('No session')
  act(() => session.updateDraft({ title: 'Mine' }))
  void session.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer({ kind: 'refused', reason: 'draft-too-large' }))
  expect(session.getSnapshot().save).toMatchObject({ phase: 'stopped', reason: 'draft-too-large' })

  const wanted = vi.fn()
  window.addEventListener('hux:conflict-dialog-wanted', wanted)
  try {
    fireEvent.click(pageButton())
    // Publish goes on as it does: to its confirmation.
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm Post' }))
    await act(() => vi.advanceTimersByTimeAsync(0))
  } finally {
    window.removeEventListener('hux:conflict-dialog-wanted', wanted)
  }

  expect(wanted).not.toHaveBeenCalled()
  const conflict = publishNotice({ kind: 'not-saved', why: 'stopped', stop: 'conflict' })
  expect(announcer()).not.toBe(conflict)
  expect(document.body.textContent).not.toContain('Choose which version to keep')
})

test('p3: an open confirmation stays open when saving stops for another reason', async () => {
  const { fake, store } = renderPublish({ body: words('Hello') })
  const session = store.get(ID)
  if (!session) throw new Error('No session')
  fireEvent.click(pageButton())
  await screen.findByRole('button', { name: 'Confirm Post' })

  act(() => session.updateDraft({ title: 'Mine' }))
  void session.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer({ kind: 'refused', reason: 'draft-too-large' }))
  expect(session.getSnapshot().save).toMatchObject({ phase: 'stopped', reason: 'draft-too-large' })

  expect(screen.getByRole('button', { name: 'Confirm Post' })).toBeTruthy()
})

test('an article switched to Post and not typed in is refused beside the composer: no save, no request, its body unchanged', async () => {
  const article = [
    { type: 'h1', children: [{ text: 'The article it was' }] },
    { type: 'p', children: [{ text: 'Its first words' }] },
  ]
  const { trpc, fake } = renderPublish({ body: article }, { composer: true })

  fireEvent.click(pageButton())

  const text = await screen.findByText(/This draft holds more than a post can show/)
  const editable = document.querySelector('[contenteditable="true"]')
  expect(editable?.getAttribute('aria-describedby')).toBe(text.parentElement?.id)
  expect(screen.queryByRole('button', { name: 'Confirm Post' })).toBeNull()
  await act(() => Promise.resolve())
  expect(fake.calls).toHaveLength(0)
  expect(publishCalls(trpc)).toHaveLength(0)
  expect(draftShown().body).toEqual(article)
})

test('a short post typed in the composer, inside the autosave delay, publishes that text', async () => {
  const { trpc, fake } = renderPublish({ body: words('Hello') }, { composer: true })
  const editor = composer.editor
  if (!editor) throw new Error('No composer')

  act(() => {
    editor.tf.select(editor.api.end([]))
    editor.tf.insertText(' and more')
  })
  // The session holds the text when the press comes: no save is due yet.
  expect(fake.calls).toHaveLength(0)
  await confirmFrom(pageButton())

  await waitFor(() => expect(fake.calls).toHaveLength(1))
  expect(JSON.stringify(fake.calls[0]?.request.changes)).toContain('Hello and more')
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(fake.applied(save.request)))
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  expect(publishCalls(trpc)[0]?.input).toEqual({ draftId: ID, revision: 2 })
})

test('the confirmation says what Cancel does, and, with a time set in Schedule, that this publishes now', async () => {
  renderPublish({ body: words('Hello') })
  fireEvent.click(pageButton())
  expect((await screen.findByTestId('confirm-description')).textContent).toBe(CONFIRM_TEXT)
})

test('with a time set in Schedule, the confirmation says scheduling is not available and this publishes now', async () => {
  renderPublish({ body: words('Hello'), scheduledAt: '2027-01-04T09:00' })
  fireEvent.click(pageButton())
  const description = (await screen.findByTestId('confirm-description')).textContent
  expect(description).toBe(CONFIRM_SCHEDULED_TEXT)
  expect(description).toMatch(/publishes now, not at the time you set/)
})

test('a publish conflict whose copy cannot be read says nothing was published and to reload, and focus goes to it', async () => {
  const { trpc } = renderPublish({ body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  act(() => publishCalls(trpc)[0]?.reject('conflict', { reason: 'publish-conflict' }))
  await waitFor(() => expect(trpc.callsTo('draft.get')).toHaveLength(1))
  act(() => trpc.callsTo('draft.get')[0]?.reject('Failed to fetch'))

  await waitFor(() => expect(summary()?.textContent).toMatch(/Nothing was published/))
  expect(summary()?.textContent).toMatch(/Reload the page to see the latest version, then publish/)
  expect(summary()?.textContent).not.toMatch(/Review it/)
  // Focus moves in an effect, which may run after the commit that showed the summary.
  await waitFor(() => expect(document.activeElement).toBe(summary()))
})

test('no answer: focus goes to the summary, which is a named region', async () => {
  const { trpc } = renderPublish({ body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))

  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))

  await waitFor(() => expect(summary()).not.toBeNull())
  // Focus moves in an effect, which may run after the commit that showed the summary.
  await waitFor(() => expect(document.activeElement).toBe(summary()))
})

test.for([
  ['the body', ['body'], true, false],
  ['the gallery', ['media'], false, true],
  ['both the body and the gallery', ['body', 'media'], true, true],
  // No field named: a short post's images are in its gallery.
  ['no field named', [], false, true],
] as const)(
  'a failed upload in %s is marked there, and only there',
  async ([, fields, composerMarked, summaryMarked]) => {
    const uploads: PublishUploads = {
      settle: () => Promise.resolve({ failed: 2, fields: [...fields] }),
    }
    const { trpc, fake } = renderPublish({ body: words('Hello') }, { composer: true, uploads })

    await confirmFrom(pageButton())

    // Shown on the page once per place (the announcer says it too, for a screen reader).
    const shown = () =>
      screen
        .queryAllByText('An image didn’t upload. Remove it or try again.')
        .filter((element) => !element.closest('[data-component="publish-announcer"]'))
    const places = Number(composerMarked) + Number(summaryMarked)
    await waitFor(() => expect(shown()).toHaveLength(places))
    const editable = document.querySelector('[contenteditable="true"]')
    expect(editable?.getAttribute('aria-invalid') === 'true').toBe(composerMarked)
    expect(
      summary()?.textContent?.includes('An image didn’t upload. Remove it or try again.') ?? false,
    ).toBe(summaryMarked)
    expect(fake.calls).toHaveLength(0)
    expect(publishCalls(trpc)).toHaveLength(0)
  },
)

test('an unexpected throw is reported, and the publish lets go', async () => {
  const reported = vi.spyOn(window, 'reportError').mockImplementation(() => undefined)
  const defect = new Error('A defect')
  const uploads: PublishUploads = { settle: () => Promise.reject(defect) }
  renderPublish({ body: words('Hello') }, { uploads })

  await confirmFrom(pageButton())

  await waitFor(() => expect(reported).toHaveBeenCalledWith(defect))
  expect(pageButton().textContent).toBe('Post')
  reported.mockRestore()
})

test('a notice that the changes could not be saved goes once the draft is saved again', async () => {
  const { trpc, fake, goOnline } = renderPublishOffline()
  await confirmFrom(pageButton())
  await waitFor(() => expect(summary()?.textContent).toMatch(/offline/))
  expect(publishCalls(trpc)).toHaveLength(0)

  await act(() => goOnline())
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(fake.applied(save.request)))

  await waitFor(() => expect(summary()).toBeNull())
})

test('a dropped draft leaves no publish view behind', async () => {
  const { trpc, store } = renderPublish({ body: words('Hello') })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))
  await waitFor(() => expect(summary()).not.toBeNull())

  await act(async () => (await store.pauseSaving(ID)).drop())

  expect(summary()).toBeNull()
})

test('a draft made on this page (its scope key is not its id) leaves for the post once published', async () => {
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  setNavigation({ pathname: '/create' })
  render(
    <TextEditorProvider>
      <StoreProbe />
      <PublishRequestProvider>
        <DraftScope draftId={null} page>
          <div data-testid="pages">
            <CreatorMain />
          </div>
          <EditProbe />
        </DraftScope>
      </PublishRequestProvider>
    </TextEditorProvider>,
    { wrapper: createTestTRPC().wrapper },
  )
  const store = heldStore()
  store.enableSaving(fake.saving)
  const session = store.get(null)
  if (!session) throw new Error('No new draft')

  fireEvent.click(screen.getByRole('button', { name: 'Type' }))
  void session.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(fake.applied(save.request)))
  const id = session.getSnapshot().draftId
  expect(id).toBe(save.request.id)
  expect(session.key).not.toBe(id)

  act(() => markDraftPublished(save.request.id, POST_HREF))

  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(POST_HREF))
  expect(screen.getByTestId('pages').innerHTML).toBe('')
})

// A shown problem lasts only while its field holds the value it was found in.

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const NO_SPACE = [{ field: 'space', reason: 'space-missing' }]

test('a close that an outcome kept focus through leaves nothing for the next close', async () => {
  const { trpc } = renderPublish({ body: words('Hello') }, { space: true })
  // The spaces are loaded: the space field's control takes the refusal's focus, and still could later.
  act(() => {
    trpc.queryClient.setQueryData(SPACE_LIST_KEY, SERVER_SPACES)
  })
  await screen.findByRole('radio', { name: 'Tech' })
  const trigger = pageButton()
  act(() => trigger.focus())
  await confirmFrom(trigger)
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  act(() =>
    publishCalls(trpc)[0]?.reject('refused', {
      reason: 'post-not-publishable',
      problems: NO_SPACE,
    }),
  )
  const group = await screen.findByRole('radiogroup', { name: 'Space' })
  await waitFor(() => expect(group.contains(document.activeElement)).toBe(true))
  const field = document.activeElement
  await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
  expect(document.activeElement).toBe(field)

  // The next confirmation, opened and canceled: its close gives focus back to what had it.
  act(() => trigger.focus())
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel the confirmation' }))
  await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
  expect(document.activeElement).toBe(trigger)
})

test('choosing a space clears “Choose a space.” and the group’s aria-invalid', async () => {
  const { trpc } = renderPublish({ body: words('Hello') }, { space: true })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  act(() =>
    publishCalls(trpc)[0]?.reject('refused', {
      reason: 'post-not-publishable',
      problems: NO_SPACE,
    }),
  )
  const group = await screen.findByRole('radiogroup', { name: 'Space' })
  await waitFor(() => expect(group.getAttribute('aria-invalid')).toBe('true'))
  expect(screen.getAllByText('Choose a space.').length).toBeGreaterThan(0)

  press('Choose a space')

  expect(screen.queryByText('Choose a space.')).toBeNull()
  expect(group.getAttribute('aria-invalid')).toBeNull()
  expect(group.getAttribute('aria-describedby')).toBe('publish-space-help')
})

test('a post refused for holding more than its paragraph, then made an article, shows none of it', () => {
  const article = [
    { type: 'h1', children: [{ text: 'A heading' }] },
    { type: 'p', children: [{ text: 'Words' }] },
  ]
  renderPublish({ body: article })
  fireEvent.click(pageButton())
  expect(summary()?.textContent).toMatch(/more than a post can show/)

  press('Make it an article')

  expect(summary()).toBeNull()
  expect(screen.queryByText(/more than a post can show/)).toBeNull()
})

test('an article refused for its space, then made a post, shows none of it', () => {
  renderPublish({ type: 'article', title: 'A title', body: words('Hello') })
  press('Request publish')
  expect(summary()?.textContent).toMatch(/Choose a space\./)

  press('Make it a post')

  expect(summary()).toBeNull()
})

test('an edit of the body clears the body’s problem; the summary goes and nothing is announced again', () => {
  renderPublish({ body: words('  ') })
  fireEvent.click(pageButton())
  expect(summary()?.textContent).toMatch(/Write something or add an image\./)
  const said = announcer()

  press('Type')

  expect(summary()).toBeNull()
  expect(announcer()).toBe(said)
})

test('a problem of one field stays when another field changes', () => {
  renderPublish({ body: words('  ') })
  fireEvent.click(pageButton())

  press('Change the title')
  press('Choose a space')

  expect(summary()?.textContent).toMatch(/Write something or add an image\./)
})

test('a field emptied after a clean check shows nothing until the next press', async () => {
  renderPublish({ body: words('Hello') })
  fireEvent.click(pageButton())
  expect(await screen.findByRole('button', { name: 'Confirm Post' })).toBeTruthy()

  press('Empty the body')

  expect(summary()).toBeNull()
  fireEvent.click(pageButton())
  expect(summary()?.textContent).toMatch(/Write something or add an image\./)
})

// The notices' own rules, against other drafts and other saves.

test('the uploads are asked about the draft being published', async () => {
  const settle = vi.fn<PublishUploads['settle']>(() => Promise.resolve({ failed: 0, fields: [] }))
  const { trpc } = renderPublish({ body: words('Hello') }, { uploads: { settle } })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  expect(settle).toHaveBeenCalledExactlyOnceWith(ID, expect.any(AbortSignal))
})

test('a notice that is not about saving stays after a later save of the draft', async () => {
  const { trpc, fake, store } = renderPublish({ body: words('Hello') })
  const held = { store }
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  act(() => publishCalls(trpc)[0]?.reject('conflict', { reason: 'publish-conflict' }))
  // The saved copy cannot be read, so the notice says to reload (#72 loads it in place otherwise).
  await waitFor(() => expect(trpc.callsTo('draft.get')).toHaveLength(1))
  act(() => trpc.callsTo('draft.get')[0]?.reject('Failed to fetch'))
  await waitFor(() => expect(summary()?.textContent).toMatch(/Nothing was published/))

  press('Type')
  const session = held.store?.get(ID)
  if (!session) throw new Error('No session')
  void session.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const save = fake.calls[0]
  if (!save) throw new Error('No save')
  await act(() => save.answer(fake.applied(save.request)))

  expect(summary()?.textContent).toMatch(/Nothing was published/)
})

test('a save of another draft leaves this draft’s notice that its changes could not be saved', async () => {
  const { fake, store } = renderPublish({ body: words('Hello') }, { other: true })
  press('Type')
  await confirmFrom(pageButton())
  await waitFor(() => expect(fake.calls).toHaveLength(1))
  const stopped = fake.calls[0]
  if (!stopped) throw new Error('No save')
  await act(() => stopped.answer({ kind: 'refused', reason: 'draft-too-large' }))
  await waitFor(() => expect(summary()?.textContent).toMatch(/nothing was published/))

  const other = store.get(OTHER)
  if (!other) throw new Error('No other draft')
  act(() => other.updateDraft({ title: 'Other title' }))
  void other.flush()
  await waitFor(() => expect(fake.calls).toHaveLength(2))
  const save = fake.calls[1]
  if (!save) throw new Error('No save')
  expect(save.request.id).toBe(OTHER)
  await act(() => save.answer(fake.applied(save.request)))

  expect(summary()?.textContent).toMatch(/nothing was published/)
})

test('another draft’s view changing leaves focus where the author put it', async () => {
  const { trpc, store, rerender } = renderPublish({ body: words('Hello') }, { other: true })
  // The other draft was the page's, and its publish left it a view; its controls are not here.
  rerender({ otherIsPage: true })
  press('Request publish of the other draft')
  fireEvent.click(await screen.findByRole('button', { name: /^Confirm/ }))
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  expect(publishCalls(trpc)[0]?.input).toMatchObject({ draftId: OTHER })
  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))
  await act(() => Promise.resolve())

  // This draft's page again: its outcome takes focus once.
  rerender({ otherIsPage: false })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(2))
  act(() => publishCalls(trpc)[1]?.reject('Failed to fetch'))
  await waitFor(() => expect(document.activeElement).toBe(summary()))

  const elsewhere = screen.getByRole('button', { name: 'Change the title' })
  act(() => elsewhere.focus())
  // The other draft dropped: its view goes, and this draft's messages stay where they are.
  await act(async () => (await store.pauseSaving(OTHER)).drop())
  expect(summary()?.textContent).toMatch(/it won’t publish twice/)
  expect(document.activeElement).toBe(elsewhere)
})

test('Cancel on the confirmation gives focus back to what had it', async () => {
  renderPublish({ body: words('Hello') })
  const trigger = pageButton()
  act(() => trigger.focus())
  fireEvent.click(trigger)
  const elsewhere = screen.getByRole('button', { name: 'Change the title' })
  act(() => elsewhere.focus())
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel the confirmation' }))
  await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
  expect(document.activeElement).toBe(trigger)
})

test('an outcome after the confirmation’s close moves focus after the close gave it back', async () => {
  const { trpc } = renderPublish({ body: words('Hello') })
  const trigger = pageButton()
  act(() => trigger.focus())
  await confirmFrom(trigger)
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  await act(() => vi.advanceTimersByTimeAsync(CONFIRM_EXIT_MS * 2))
  expect(document.activeElement).toBe(trigger)

  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))
  await waitFor(() => expect(document.activeElement).toBe(summary()))
})

test('dropping another draft leaves this draft’s problems and notice', async () => {
  const { trpc, store } = renderPublish({ body: words('Hello') }, { other: true })
  await confirmFrom(pageButton())
  await waitFor(() => expect(publishCalls(trpc)).toHaveLength(1))
  act(() => publishCalls(trpc)[0]?.reject('Failed to fetch'))
  await waitFor(() => expect(summary()).not.toBeNull())

  await act(async () => (await store.pauseSaving(OTHER)).drop())

  expect(summary()?.textContent).toMatch(/it won’t publish twice/)
})
